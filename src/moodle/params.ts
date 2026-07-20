export type MoodleParamValue =
  | string
  | number
  | boolean
  | undefined
  | MoodleParamValue[]
  | { [key: string]: MoodleParamValue };

export type MoodleParams = Record<string, MoodleParamValue>;

function flatten(prefix: string, value: MoodleParamValue, out: Record<string, string>): void {
  if (value === undefined) return;
  if (Array.isArray(value)) {
    value.forEach((item, i) => flatten(`${prefix}[${i}]`, item, out));
  } else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) flatten(`${prefix}[${key}]`, item, out);
  } else {
    out[prefix] = String(value);
  }
}

/**
 * Serializes nested arrays/objects into the flat bracket-notation params
 * (`courseids[0]=1&courseids[1]=2`, `options[timestart]=123`) the Moodle
 * REST web service API expects.
 */
export function buildMoodleParams(params: MoodleParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) flatten(key, value, out);
  return out;
}
