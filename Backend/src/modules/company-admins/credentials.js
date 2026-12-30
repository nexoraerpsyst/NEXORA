const { randomInt } = require("node:crypto");

const CHARACTER_GROUPS = [
  "ABCDEFGHJKLMNPQRSTUVWXYZ",
  "abcdefghijkmnopqrstuvwxyz",
  "23456789",
  "!@#$%_-",
];
const PASSWORD_CHARACTERS = CHARACTER_GROUPS.join("");

function generateTemporaryPassword(length = 32) {
  if (!Number.isInteger(length) || length < CHARACTER_GROUPS.length || length > 64) {
    throw new RangeError("Temporary password length must be from 4 to 64 characters");
  }
  const characters = CHARACTER_GROUPS.map((group) =>
    group[randomInt(group.length)],
  );
  while (characters.length < length) {
    characters.push(PASSWORD_CHARACTERS[randomInt(PASSWORD_CHARACTERS.length)]);
  }
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [characters[index], characters[swapIndex]] = [
      characters[swapIndex],
      characters[index],
    ];
  }
  return characters.join("");
}

module.exports = { generateTemporaryPassword };
