import {
  type DraftModules,
  StructuredDailyContentGenerator,
} from "./structured-daily-content.generator";

export class DeterministicDraftGenerator {
  constructor(private readonly generator = new StructuredDailyContentGenerator()) {}

  generate(
    fortuneDate: string,
    audiences?: readonly components["schemas"]["Audience"][],
  ): DraftModules {
    return this.generator.generate(fortuneDate, undefined, audiences);
  }
}
import type { components } from "@five/api-contract";
