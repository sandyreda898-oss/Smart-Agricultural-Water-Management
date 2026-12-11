import { createRoot } from "react-dom/client";
 
import "./reset.css";
import App from "./routes/App";
import "./responsive.css";
 
createRoot(document.getElementById("root")!).render(<App />);
 
