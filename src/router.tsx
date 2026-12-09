import { createRouter } from "@tanstack/react-router";
import { AppErrorComponent } from "@/lib/error-component";
import { previewPathRewrite } from "@/lib/preview-path-prefix";
import { routeTree } from "./routeTree.gen";

function publicBasepath(): string | undefined {
  const trimmed = (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "");
  return trimmed.length > 0 ? trimmed : undefined;
}

export function getRouter() {
  return createRouter({
    routeTree,
    basepath: publicBasepath(),
    rewrite: previewPathRewrite(),
    defaultErrorComponent: AppErrorComponent,
  });
}
