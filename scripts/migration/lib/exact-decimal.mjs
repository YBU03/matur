// Never accept JS Number for imported financial quantities: it may already be rounded.
export function decimal(value) {
  if (
    typeof value !== "string" ||
    value.length > 4096 ||
    !/^[+-]?\d+(?:\.\d+)?$/.test(value)
  )
    throw new TypeError(
      "Expected a plain decimal string (no Number, locale separators or exponent).",
    );
  const negative = value.startsWith("-");
  const [rawWhole, rawFraction = ""] = value.replace(/^[+-]/, "").split(".");
  const whole = rawWhole.replace(/^0+(?=\d)/, ""),
    fraction = rawFraction.replace(/0+$/, "");
  const zero = whole === "0" && !fraction;
  return {
    canonical:
      (negative && !zero ? "-" : "") + whole + (fraction ? "." + fraction : ""),
    whole,
    fraction,
    negative: negative && !zero,
  };
}
export function compareDecimal(a, b) {
  const x = decimal(a),
    y = decimal(b);
  return x.canonical === y.canonical;
}
export function assertFitsDecimal(value, precision, scale) {
  if (
    !Number.isInteger(precision) ||
    !Number.isInteger(scale) ||
    precision < 1 ||
    precision > 65 ||
    scale < 0 ||
    scale > 30 ||
    scale > precision
  )
    throw new RangeError("Unsupported MySQL DECIMAL precision/scale.");
  const x = decimal(value),
    integerDigits = x.whole === "0" ? 0 : x.whole.length;
  if (integerDigits > precision - scale || x.fraction.length > scale)
    throw new RangeError(
      "Value would overflow or require rounding; migration must stop.",
    );
  return x.canonical;
}
export function sumDecimals(values) {
  const xs = values.map(decimal),
    scale = xs.reduce((n, x) => Math.max(n, x.fraction.length), 0);
  const sum = xs.reduce(
    (a, x) =>
      a +
      BigInt((x.negative ? "-" : "") + x.whole + x.fraction.padEnd(scale, "0")),
    0n,
  );
  const digits = (sum < 0n ? -sum : sum).toString().padStart(scale + 1, "0");
  return decimal(
    (sum < 0n ? "-" : "") +
      (scale ? digits.slice(0, -scale) + "." + digits.slice(-scale) : digits),
  ).canonical;
}
