const pool = require("../../config/database");
const { recordSettingsAudit } = require("../system-settings/settings.service");
const {
  resolveCompanyActor,
  assertCompanyActorPermissions,
} = require("../business-entities/entity.authorization");

const CATEGORY_MODULES = Object.freeze({
  PERSON: "business-entities-persons",
  ORGANIZATION: "business-entities-organizations",
});

function mapCategory(row) {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    categoryCode: row.category_code,
    categoryName: row.category_name,
    entityType: row.entity_type,
    parentCategoryId: row.parent_category_id ? String(row.parent_category_id) : null,
    parentCategoryName: row.parent_category_name || null,
    description: row.description || "",
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function readCategory(queryable, companyId, categoryId, lock = false) {
  const result = await queryable.query(
    `
      SELECT category.id, category.company_id, category.category_code,
             category.category_name, category.entity_type,
             category.parent_category_id, parent.category_name AS parent_category_name,
             category.description, category.status, category.created_at,
             category.updated_at
      FROM business_entity_categories category
      LEFT JOIN business_entity_categories parent
        ON parent.id = category.parent_category_id
       AND parent.company_id = category.company_id
      WHERE category.company_id = $1 AND category.id = $2
      ${lock ? "FOR SHARE OF category" : ""}
    `,
    [companyId, categoryId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Category not found"), { statusCode: 404 });
  }
  return result.rows[0];
}

function permissionRequirement(entityType, action) {
  const normalizedType = String(entityType || "").trim().toUpperCase();
  const moduleName = CATEGORY_MODULES[normalizedType];
  if (!moduleName) {
    throw Object.assign(new Error("Category entity type is invalid"), {
      statusCode: 400,
    });
  }
  return {
    permissionCode: `${moduleName}:${action}`,
    moduleName,
  };
}

async function withCategoryTransaction(operation, options = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const result = await operation(client);
    await client.query("COMMIT");
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505" && options.uniqueErrorMessage) {
      error.statusCode = 409;
      error.message = options.uniqueErrorMessage;
    }
    if (error.code === "23503" && options.foreignKeyErrorMessage) {
      error.statusCode = 409;
      error.message = options.foreignKeyErrorMessage;
    }
    throw error;
  } finally {
    client.release();
  }
}

async function recordCategoryAudit(client, companyId, audit, action, id, oldValues, newValues) {
  await recordSettingsAudit(client, {
    companyId,
    userId: audit.userId,
    module: "BUSINESS_ENTITY_CATEGORIES",
    action,
    recordId: id,
    oldValues,
    newValues,
    ipAddress: audit.ipAddress,
  });
}

async function nextCategoryCodeNumber(client, companyId) {
  const existing = await client.query(
    `
      SELECT COALESCE(
        MAX((regexp_match(category_code, '^BEC-[A-Z0-9]+-([0-9]+)$'))[1]::BIGINT),
        0
      )::TEXT AS highest_number
      FROM business_entity_categories
      WHERE company_id = $1
        AND category_code ~ '^BEC-[A-Z0-9]+-([0-9]+)$'
    `,
    [companyId],
  );
  await client.query(
    `
      INSERT INTO business_entity_category_sequences (company_id, last_number)
      VALUES ($1, 0)
      ON CONFLICT (company_id) DO NOTHING
    `,
    [companyId],
  );
  const sequence = await client.query(
    `
      UPDATE business_entity_category_sequences
      SET last_number = GREATEST(last_number, $2::BIGINT) + 1,
          updated_at = NOW()
      WHERE company_id = $1
      RETURNING last_number
    `,
    [companyId, existing.rows[0]?.highest_number || "0"],
  );
  return sequence.rows[0].last_number;
}

async function seedInitialCategories(companyId, client, entityTypes, audit) {
  const company = await client.query(
    "SELECT company_code FROM companies WHERE id = $1",
    [companyId],
  );
  if (company.rowCount === 0) {
    throw Object.assign(new Error("Company not found"), { statusCode: 404 });
  }
  const initial = [
    ["PERSON", "Employee"],
    ["PERSON", "Customer"],
    ["PERSON", "Supplier"],
    ["ORGANIZATION", "Company"],
    ["ORGANIZATION", "Customer"],
    ["ORGANIZATION", "Supplier"],
  ].filter(([entityType]) => entityTypes.includes(entityType));

  for (const [entityType, categoryName] of initial) {
    const existing = await client.query(
      `
        SELECT id FROM business_entity_categories
        WHERE company_id = $1 AND entity_type = $2
          AND LOWER(BTRIM(category_name)) = LOWER(BTRIM($3))
      `,
      [companyId, entityType, categoryName],
    );
    if (existing.rowCount > 0) continue;

    const number = await nextCategoryCodeNumber(client, companyId);
    const code = `BEC-${company.rows[0].company_code}-${String(number).padStart(5, "0")}`;
    const inserted = await client.query(
      `
        INSERT INTO business_entity_categories (
          company_id, category_code, category_name, entity_type, description, status
        )
        VALUES ($1, $2, $3, $4, '', 'ACTIVE')
        ON CONFLICT DO NOTHING
        RETURNING *
      `,
      [companyId, code, categoryName, entityType],
    );
    if (inserted.rowCount > 0) {
      await recordCategoryAudit(
        client,
        companyId,
        audit,
        "SEEDED",
        inserted.rows[0].id,
        null,
        mapCategory(inserted.rows[0]),
      );
    }
  }
}

async function listCategories(companyId, audit) {
  return withCategoryTransaction(async client => {
    const actor = await resolveCompanyActor(client, companyId, audit?.userId);
    const entityTypes = actor.role === "COMPANY_SYSTEM_ADMIN"
      ? Object.keys(CATEGORY_MODULES)
      : Object.entries(CATEGORY_MODULES)
        .filter(([entityType, moduleName]) =>
          actor.permissions.some(permission =>
            permission.permission_code === `${moduleName}:view` &&
            permission.module_name === moduleName,
          ),
        )
        .map(([entityType]) => entityType);
    if (entityTypes.length === 0) {
      throw Object.assign(new Error("Category view permission is required"), {
        statusCode: 403,
      });
    }

    await seedInitialCategories(companyId, client, entityTypes, audit);
    const result = await client.query(
      `
        SELECT category.id, category.company_id, category.category_code,
               category.category_name, category.entity_type,
               category.parent_category_id, parent.category_name AS parent_category_name,
               category.description, category.status, category.created_at,
               category.updated_at
        FROM business_entity_categories category
        LEFT JOIN business_entity_categories parent
          ON parent.id = category.parent_category_id
         AND parent.company_id = category.company_id
        WHERE category.company_id = $1
          AND category.entity_type = ANY($2::TEXT[])
        ORDER BY category.entity_type, category.category_name, category.id
      `,
      [companyId, entityTypes],
    );
    return result.rows.map(mapCategory);
  });
}

async function getCategory(companyId, categoryId, audit) {
  return withCategoryTransaction(async client => {
    const category = await readCategory(client, companyId, categoryId, true);
    const entityType = String(category.entity_type || "").trim().toUpperCase();
    if (!CATEGORY_MODULES[entityType]) {
      throw Object.assign(new Error("Category not found"), { statusCode: 404 });
    }
    const actor = await resolveCompanyActor(client, companyId, audit?.userId);
    assertCompanyActorPermissions(
      actor,
      [permissionRequirement(category.entity_type, "view")],
    );
    return mapCategory(category);
  });
}

async function createCategory(companyId, input, audit) {
  const entityType = String(input.entityType || "").trim().toUpperCase();
  const requirement = permissionRequirement(entityType, "create");
  return withCategoryTransaction(async client => {
    const actor = await resolveCompanyActor(client, companyId, audit?.userId);
    assertCompanyActorPermissions(actor, [requirement]);

    if (input.parentCategoryId) {
      const parent = await client.query(
        `
          SELECT id FROM business_entity_categories
          WHERE id = $1 AND company_id = $2
            AND entity_type = $3
        `,
        [input.parentCategoryId, companyId, entityType],
      );
      if (parent.rowCount === 0) {
        throw Object.assign(
          new Error("Parent category must belong to this company and entity type"),
          { statusCode: 400 },
        );
      }
    }

    const company = await client.query(
      "SELECT company_code FROM companies WHERE id = $1",
      [companyId],
    );
    if (company.rowCount === 0) {
      throw Object.assign(new Error("Company not found"), { statusCode: 404 });
    }
    const number = await nextCategoryCodeNumber(client, companyId);
    const categoryCode =
      `BEC-${company.rows[0].company_code}-${String(number).padStart(5, "0")}`;
    const result = await client.query(
      `
        INSERT INTO business_entity_categories (
          company_id, category_code, category_name, entity_type,
          parent_category_id, description, status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *
      `,
      [
        companyId,
        categoryCode,
        input.categoryName.trim(),
        entityType,
        input.parentCategoryId || null,
        input.description?.trim() || "",
        (input.status || "ACTIVE").toUpperCase(),
      ],
    );
    const category = mapCategory(result.rows[0]);
    await recordCategoryAudit(
      client,
      companyId,
      audit,
      "CREATED",
      category.id,
      null,
      category,
    );
    return category;
  }, { uniqueErrorMessage: "A category with this name or code already exists" });
}

async function updateCategory(companyId, categoryId, input, audit) {
  return withCategoryTransaction(async client => {
    const existing = await client.query(
      `SELECT * FROM business_entity_categories
       WHERE id = $1 AND company_id = $2 FOR UPDATE`,
      [categoryId, companyId],
    );
    if (existing.rowCount === 0) {
      throw Object.assign(new Error("Category not found"), { statusCode: 404 });
    }
    const currentType = String(existing.rows[0].entity_type || "").trim().toUpperCase();
    const requestedType = input.entityType
      ? String(input.entityType).trim().toUpperCase()
      : currentType;
    const requirements = [
      permissionRequirement(currentType, "edit"),
      permissionRequirement(requestedType, "edit"),
    ];
    const actor = await resolveCompanyActor(client, companyId, audit?.userId);
    assertCompanyActorPermissions(actor, requirements);

    if (input.parentCategoryId) {
      if (String(input.parentCategoryId) === String(categoryId)) {
        throw Object.assign(new Error("A category cannot be its own parent"), { statusCode: 400 });
      }
      const descendant = await client.query(
        `
          WITH RECURSIVE descendants AS (
            SELECT id, parent_category_id
            FROM business_entity_categories
            WHERE id = $1 AND company_id = $2
            UNION ALL
            SELECT child.id, child.parent_category_id
            FROM business_entity_categories child
            JOIN descendants parent ON child.parent_category_id = parent.id
            WHERE child.company_id = $2
          )
          SELECT 1 FROM descendants WHERE id = $3 LIMIT 1
        `,
        [categoryId, companyId, input.parentCategoryId],
      );
      if (descendant.rowCount > 0) {
        throw Object.assign(
          new Error("The parent cannot be a child or descendant of this category"),
          { statusCode: 400 },
        );
      }
      const parent = await client.query(
        `
          SELECT id FROM business_entity_categories
          WHERE id = $1 AND company_id = $2 AND entity_type = $3
        `,
        [input.parentCategoryId, companyId, requestedType],
      );
      if (parent.rowCount === 0) {
        throw Object.assign(
          new Error("Parent category must belong to this company and entity type"),
          { statusCode: 400 },
        );
      }
    }
    await client.query(
      `
        UPDATE business_entity_categories
        SET category_name = $1, entity_type = $2, parent_category_id = $3,
            description = $4, status = $5, updated_at = NOW()
        WHERE id = $6 AND company_id = $7
      `,
      [
        input.categoryName.trim(),
        requestedType,
        input.parentCategoryId || null,
        input.description?.trim() || "",
        (input.status || "ACTIVE").toUpperCase(),
        categoryId,
        companyId,
      ],
    );
    const updated = mapCategory(await readCategory(client, companyId, categoryId));
    await recordCategoryAudit(
      client,
      companyId,
      audit,
      "UPDATED",
      categoryId,
      mapCategory(existing.rows[0]),
      updated,
    );
    return updated;
  }, { uniqueErrorMessage: "A category with this name already exists" });
}

async function setCategoryStatus(companyId, categoryId, status, audit) {
  return withCategoryTransaction(async client => {
    const existing = await client.query(
      `SELECT * FROM business_entity_categories
       WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [companyId, categoryId],
    );
    if (existing.rowCount === 0) {
      throw Object.assign(new Error("Category not found"), { statusCode: 404 });
    }
    const entityType = String(existing.rows[0].entity_type || "").trim().toUpperCase();
    const actor = await resolveCompanyActor(client, companyId, audit?.userId);
    assertCompanyActorPermissions(
      actor,
      [permissionRequirement(entityType, "edit")],
    );
    await client.query(
      `
        UPDATE business_entity_categories
        SET status = $1, updated_at = NOW()
        WHERE id = $2 AND company_id = $3
      `,
      [status, categoryId, companyId],
    );
    const updated = mapCategory(await readCategory(client, companyId, categoryId));
    await recordCategoryAudit(
      client,
      companyId,
      audit,
      "STATUS_CHANGED",
      categoryId,
      mapCategory(existing.rows[0]),
      updated,
    );
    return updated;
  });
}

async function deleteCategory(companyId, categoryId, audit) {
  return withCategoryTransaction(async client => {
    const category = await client.query(
      `SELECT * FROM business_entity_categories
       WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [companyId, categoryId],
    );
    if (category.rowCount === 0) {
      throw Object.assign(new Error("Category not found"), { statusCode: 404 });
    }
    const actor = await resolveCompanyActor(client, companyId, audit?.userId);
    assertCompanyActorPermissions(
      actor,
      [permissionRequirement(category.rows[0].entity_type, "delete")],
    );
    const assigned = await client.query(
      "SELECT 1 FROM business_entity_category_assignments WHERE company_id = $1 AND category_id = $2 LIMIT 1",
      [companyId, categoryId],
    );
    if (assigned.rowCount > 0) {
      throw Object.assign(
        new Error("This category is assigned to a Business Entity record and cannot be deleted"),
        { statusCode: 409 },
      );
    }
    const children = await client.query(
      "SELECT 1 FROM business_entity_categories WHERE company_id = $1 AND parent_category_id = $2 LIMIT 1",
      [companyId, categoryId],
    );
    if (children.rowCount > 0) {
      throw Object.assign(
        new Error("This category has child categories and cannot be deleted"),
        { statusCode: 409 },
      );
    }
    await client.query(
      "DELETE FROM business_entity_categories WHERE id = $1 AND company_id = $2",
      [categoryId, companyId],
    );
    await recordCategoryAudit(
      client,
      companyId,
      audit,
      "DELETED",
      categoryId,
      mapCategory(category.rows[0]),
      null,
    );
    return { deleted: true };
  }, {
    foreignKeyErrorMessage:
      "This category is still assigned to a Business Entity record or child category",
  });
}

module.exports = {
  listCategories,
  getCategory,
  createCategory,
  updateCategory,
  setCategoryStatus,
  deleteCategory,
};
