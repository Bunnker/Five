import Ajv2020, { type ValidateFunction } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

import { OUTFIT_LIBRARY_SCHEMA } from "@five/api-contract/outfit-library-schema";
import type { components } from "./generated";

type SchemaName = keyof typeof OUTFIT_LIBRARY_SCHEMA.$defs & keyof components["schemas"];
const validator = new Ajv2020({ allErrors: true, strict: false });
addFormats(validator);
validator.addSchema(OUTFIT_LIBRARY_SCHEMA);
const checks = new Map<SchemaName, ValidateFunction>();

export { isOutfitSchema as isContractSchema };

export function isOutfitSchema<Name extends SchemaName>(
  name: Name,
  value: unknown,
): value is components["schemas"][Name] {
  let check = checks.get(name);
  if (check === undefined) {
    check = validator.compile({ $ref: `${OUTFIT_LIBRARY_SCHEMA.$id}#/$defs/${name}` });
    checks.set(name, check);
  }
  return check(value) === true;
}
