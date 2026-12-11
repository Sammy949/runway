import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { loadAnalytics } from "./analytics.ts";

// Netlify's edge can carry the OAuth code and state onto the page after sign-in. They're used up, but keep
// them out of history and analytics.
const params = new URLSearchParams(location.search);
if (params.has("code") || params.has("state")) {
  params.delete("code");
  params.delete("state");
  history.replaceState(null, "", location.pathname + (params.size ? `?${params}` : "") + location.hash);
}
loadAnalytics();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
