import { Module } from "@nestjs/common";

import {
  personalFortuneEnabledFromEnvironment,
  PersonalFortuneService,
  PERSONAL_FORTUNE_SERVICE,
} from "./personal-fortune.service";

/**
 * Registers the internal seam without adding a controller or public route.
 * The explicit environment flag keeps the personal experiment closed by default.
 */
@Module({
  exports: [PERSONAL_FORTUNE_SERVICE],
  providers: [
    {
      provide: PERSONAL_FORTUNE_SERVICE,
      useFactory: () =>
        new PersonalFortuneService({
          enabled: personalFortuneEnabledFromEnvironment(process.env),
        }),
    },
  ],
})
export class PersonalFortuneModule {}
