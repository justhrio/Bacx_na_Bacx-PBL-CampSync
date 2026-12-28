import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "bootstrap-icons/font/bootstrap-icons.css";
import "./styles/metis-scss/main.scss";
import "./styles/index.css";
import App from "./app/App.tsx";

createRoot(document.getElementById("root")!).render(<App />);
