import { FIT_SCRIPT_HASH } from "@pawl/ui/fit-script";

export function pagePolicy(form: string, ...scripts: string[]): string {
  return [
    "default-src 'none'",
    `script-src ${[FIT_SCRIPT_HASH, ...scripts].join(" ")}`,
    "style-src 'unsafe-inline'",
    "img-src 'self'",
    "font-src 'self'",
    "base-uri 'none'",
    `form-action ${form}`,
    "frame-ancestors 'none'",
    "require-trusted-types-for 'script'",
  ].join("; ");
}

export const STATIC_PAGE_POLICY = pagePolicy("'none'");
