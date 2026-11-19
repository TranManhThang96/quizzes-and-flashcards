import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import "./index.css";
import { OfflineBanner } from "./components/OfflineBanner";
import { ConfirmProvider } from "./components/ui/Confirm";
import { ToastProvider } from "./components/ui/Toast";
import { UpdatePrompt } from "./components/UpdatePrompt";
import { registerServiceWorker } from "./pwa/register";
import { queryClient } from "./queryClient";
import { router } from "./routes";

registerServiceWorker();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToastProvider>
      <ConfirmProvider>
        <QueryClientProvider client={queryClient}>
          <OfflineBanner />
          <RouterProvider router={router} />
          <UpdatePrompt />
        </QueryClientProvider>
      </ConfirmProvider>
    </ToastProvider>
  </StrictMode>,
);
