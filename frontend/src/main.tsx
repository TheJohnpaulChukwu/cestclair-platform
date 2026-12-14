import { createRoot } from "react-dom/client";
const root = document.getElementById("root");
if (!root) throw new Error("Missing application mount");
createRoot(root).render(
  <main>
    <h1>C’est Clair</h1>
    <p>Local development build</p>
  </main>,
);
