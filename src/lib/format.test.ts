import { describe, expect, it } from "bun:test";

import { formatBytes, formatCode, issuerInitial, isValidCode, sanitizeSecret } from "./format";

describe("isValidCode", () => {
  it("accepts 6–8 digits including leading zeros", () => {
    for (const code of ["012345", "1234567", "00001234"]) {
      expect(isValidCode(code)).toBe(true);
    }
  });

  it("rejects placeholders, non-digits and invalid lengths", () => {
    for (const code of ["", "------", "dddddd", "12345a", "123 456", "12345", "123456789"]) {
      expect(isValidCode(code)).toBe(false);
    }
  });
});

describe("formatCode", () => {
  it("formats 6-digit code with middle space", () => {
    expect(formatCode("123456")).toBe("123 456");
  });

  it("formats 8-digit code with middle space", () => {
    expect(formatCode("12345678")).toBe("1234 5678");
  });

  it("returns other lengths as-is", () => {
    expect(formatCode("12345")).toBe("12345");
    expect(formatCode("1234567")).toBe("1234567");
    expect(formatCode("")).toBe("");
  });
});

describe("issuerInitial", () => {
  it("extracts first character uppercase", () => {
    expect(issuerInitial("google")).toBe("G");
    expect(issuerInitial("GitHub")).toBe("G");
    expect(issuerInitial("AWS")).toBe("A");
  });

  it("handles empty string gracefully", () => {
    expect(issuerInitial("")).toBe("?");
  });
});

describe("sanitizeSecret", () => {
  it("strips spaces and converts to uppercase", () => {
    expect(sanitizeSecret("jbsw y3dp ehpk 3pxp")).toBe("JBSWY3DPEHPK3PXP");
    expect(sanitizeSecret("  jbsw\ty3dp\n ")).toBe("JBSWY3DP");
  });

  it("keeps already sanitized secret unchanged", () => {
    expect(sanitizeSecret("JBSWY3DPEHPK3PXP")).toBe("JBSWY3DPEHPK3PXP");
  });
});

describe("formatBytes", () => {
  it("formats download sizes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(-10)).toBe("0 B");
    expect(formatBytes(Number.NaN)).toBe("0 B");
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5 MB");
  });
});
