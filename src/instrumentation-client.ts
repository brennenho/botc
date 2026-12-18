import { initializeAppInstall } from "@/lib/app-install";
import { initializeClientObservability } from "@/lib/observability/client";

initializeAppInstall();
void initializeClientObservability();
