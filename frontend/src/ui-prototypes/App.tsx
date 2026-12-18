import { createRoot } from "react-dom/client";
import { Prototype } from "./Prototype.js";
import inlet from "./Inlet-light.svg";
const favicon = document.createElement("link");
favicon.rel = "icon";
favicon.href = inlet;
document.head.append(favicon);
createRoot(document.getElementById("root")!).render(<Prototype />);
