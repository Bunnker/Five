import type { components } from "@five/api-contract";
import { Controller, Get, Headers, Logger, Query, Res } from "@nestjs/common";
import { resolveHttpRequestId } from "../http/request-id";
import { CalendarSummaryService, calendarSummaryDates } from "./calendar-summary.service";
import type { DailyContentHttpReply } from "./daily-content.controller";
@Controller("api/v1")
export class CalendarSummaryController {
  private readonly logger = new Logger(CalendarSummaryController.name);
  constructor(private readonly summary: CalendarSummaryService) {}
  @Get("calendar")
  async read(
    @Query("startDate") start: unknown,
    @Query("endDate") end: unknown,
    @Headers("x-request-id") incoming: string | undefined,
    @Res({ passthrough: true }) reply: DailyContentHttpReply,
  ): Promise<
    components["schemas"]["PublicCalendarSummary"] | components["schemas"]["ErrorEnvelope"]
  > {
    const requestId = resolveHttpRequestId(incoming);
    reply.header("X-Request-Id", requestId);
    reply.header("Cache-Control", "no-store");
    const dates = calendarSummaryDates(start, end);
    if (!dates) {
      reply.status(400);
      return {
        error: {
          code: "INVALID_ARGUMENT",
          message: "请选择连续1至42天的有效日期。",
          details: {},
          requestId,
          retryable: false,
        },
      };
    }
    try {
      const result = await this.summary.read(dates);
      reply.header("Cache-Control", result.cacheControl);
      reply.status(200);
      return result.body;
    } catch (error) {
      this.logger.error({
        requestId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      reply.status(503);
      return {
        error: {
          code: "CONTENT_NOT_READY",
          message: "日历信息暂时无法读取，请稍后重试。",
          details: {},
          requestId,
          retryable: true,
        },
      };
    }
  }
}
