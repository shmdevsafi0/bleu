import { describe, expect, it } from "vitest";
import { decryptBadgeToken, encryptBadgeToken } from "./badgeToken";

describe("jetons de badge", () => {
  const key = Buffer.alloc(32, 7);

  it("déchiffre un jeton authentique", () => {
    const token = encryptBadgeToken("MEMBER-42", key);
    expect(decryptBadgeToken(token, key)).toBe("MEMBER-42");
  });

  it("rejette les jetons altérés ou signés avec une autre clé", () => {
    const token = encryptBadgeToken("MEMBER-42", key);
    const [, encoded] = token.split(".");
    const altered = `A1.${encoded.slice(0, 5)}${encoded[5] === "A" ? "B" : "A"}${encoded.slice(6)}`;

    expect(decryptBadgeToken(token, Buffer.alloc(32, 8))).toBeNull();
    expect(decryptBadgeToken(altered, key)).toBeNull();
    expect(decryptBadgeToken("invalid", key)).toBeNull();
  });
});
