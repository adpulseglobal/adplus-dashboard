import {
  Body, type CanActivate, Controller, type ExecutionContext, ForbiddenException, Get, Injectable, Patch, Post, Req, Res, UseGuards,
} from "@nestjs/common";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { META_ADS_PERMISSION } from "../../../../packages/contracts/src/meta-ads";
import { readCookie } from "../auth/auth.cookies";
import { authenticatedRequest, CsrfGuard, PermissionsGuard, RequirePermissions, SessionGuard } from "../auth/auth.guard";
import { MetaAdsService } from "./meta-ads.service";

const STATE_COOKIE = "adpulse_meta_ads_state";
const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

@Injectable()
export class MetaAdsAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = authenticatedRequest(context.switchToHttp().getRequest<Request>());
    if (!user.isSuperAdmin || user.mustResetPassword) throw new ForbiddenException("Only the Super Admin can manage Meta Ads settings.");
    return true;
  }
}

@Controller()
export class MetaAdsController {
  constructor(private readonly meta: MetaAdsService) {}

  @Get("auth/meta-ads/settings")
  @UseGuards(SessionGuard, MetaAdsAdminGuard)
  settings() { return this.meta.getSettings(); }

  @Get("auth/meta-ads/accounts")
  @UseGuards(SessionGuard, MetaAdsAdminGuard)
  accounts() { return this.meta.getAccounts(); }

  @Patch("auth/meta-ads/account")
  @UseGuards(SessionGuard, MetaAdsAdminGuard, CsrfGuard)
  selectAccount(@Body() body: { accountId?: unknown } | undefined) {
    return this.meta.selectAccount(body?.accountId);
  }

  @Patch("auth/meta-ads/settings")
  @UseGuards(SessionGuard, MetaAdsAdminGuard, CsrfGuard)
  saveSettings(@Body() body: unknown) { return this.meta.savePreferences(body); }

  @Post("auth/meta-ads/start")
  @UseGuards(SessionGuard, MetaAdsAdminGuard, CsrfGuard)
  async start(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const state = randomBytes(32).toString("base64url");
    const authorizationUrl = await this.meta.startAuthorization(state, authenticatedRequest(request).id);
    response.setHeader("Set-Cookie", stateCookie(state, 600));
    return { authorizationUrl };
  }

  @Get("auth/meta-ads/callback")
  async callback(@Req() request: Request, @Res() response: Response): Promise<void> {
    response.setHeader("Set-Cookie", stateCookie("", 0));
    response.setHeader("Referrer-Policy", "no-referrer");
    const destination = new URL("/settings", process.env.WEB_ORIGIN ?? "http://localhost:3000");
    destination.searchParams.set("tab", "meta-ads");
    let outcome = "error";
    const state = request.query.state;
    const saved = readCookie(request, STATE_COOKIE);
    try {
      if (typeof state === "string" && saved && STATE_PATTERN.test(state) && STATE_PATTERN.test(saved) &&
          timingSafeEqual(Buffer.from(state), Buffer.from(saved))) {
        const userId = await this.meta.consumeAuthorization(state);
        const code = request.query.code;
        if (userId && !request.query.error && typeof code === "string" && code) {
          await this.meta.connect(code, userId);
          outcome = "connected";
        }
      }
    } catch {
      // OAuth responses and exchange errors can contain sensitive data.
    }
    destination.searchParams.set("metaConnection", outcome);
    response.redirect(303, destination.toString());
  }

  @Post("reports/meta-ads/campaign-performance")
  @UseGuards(SessionGuard, PermissionsGuard, CsrfGuard)
  @RequirePermissions(META_ADS_PERMISSION)
  report(@Body() body: unknown) { return this.meta.report(body); }

  @Post("reports/meta-ads/instagram-follows")
  @UseGuards(SessionGuard, PermissionsGuard, CsrfGuard)
  @RequirePermissions(META_ADS_PERMISSION)
  instagramFollows(@Body() body: unknown) { return this.meta.instagramFollows(body); }
}

function stateCookie(state: string, maxAge: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${STATE_COOKIE}=${state}; HttpOnly; SameSite=Lax; Path=/auth/meta-ads; Max-Age=${maxAge}${secure}`;
}
