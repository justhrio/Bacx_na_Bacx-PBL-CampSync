import DepartmentHeadPortal from "./components/DepartmentHeadInterface";
import { PublicSurveyPage } from "./components/PublicSurveyPage";

function getPublicSurveyTokenFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  const pathMatch = window.location.pathname.match(/^\/survey\/([^/]+)\/?$/i);
  if (pathMatch && pathMatch[1]) {
    try {
      return decodeURIComponent(pathMatch[1]);
    } catch {
      return pathMatch[1];
    }
  }
  const searchParams = new URLSearchParams(window.location.search);
  const queryToken = searchParams.get("survey")?.trim();
  return queryToken || null;
}

export default function App() {
  const publicSurveyToken = getPublicSurveyTokenFromLocation();
  if (publicSurveyToken) {
    return <PublicSurveyPage surveyToken={publicSurveyToken} />;
  }
  return <DepartmentHeadPortal />;
}
