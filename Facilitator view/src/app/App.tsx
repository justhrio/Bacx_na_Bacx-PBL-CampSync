import { useState, useEffect } from "react";
import { FacilitatorInterface } from "./components/FacilitatorInterface";
import { MetisLogin, type MetisLoginCredentials } from "./components/MetisLogin";
import {
  clearPortalSession,
  getRememberEmailStorageKey,
  restorePortalSession,
  signInPortalUser,
  type PortalUser,
} from "../lib/auth";

export default function App() {
  const [currentUser, setCurrentUser] = useState<PortalUser | null>(() =>
    restorePortalSession("facilitator")
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  useEffect(() => {
    const restored = restorePortalSession("facilitator");
    if (restored) {
      setCurrentUser(restored);
    }
  }, []);

  const handleLogin = async (creds: MetisLoginCredentials) => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const result = await signInPortalUser("facilitator", creds);
      if (!result.ok || !result.user) {
        const msg = result.error || "Sign in failed. Please check your credentials.";
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      setCurrentUser(result.user);
      return { ok: true };
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    clearPortalSession("facilitator");
    setCurrentUser(null);
    setAuthError(null);
  };

  if (!currentUser) {
    return (
      <MetisLogin
        portal="facilitator"
        onSubmit={handleLogin}
        error={authError}
        loading={authLoading}
        rememberEmailStorageKey={getRememberEmailStorageKey("facilitator")}
        onClearError={() => setAuthError(null)}
      />
    );
  }

  return <FacilitatorInterface onLogout={handleLogout} currentUser={currentUser} />;
}
