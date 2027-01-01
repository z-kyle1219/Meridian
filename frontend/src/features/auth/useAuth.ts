import { useEffect, useState, type FormEvent } from "react";
import { authenticate } from "../../api/auth";
import { AUTH_EXPIRED_EVENT, TOKEN_STORAGE_KEY } from "../../api/client";
import { clearMediaCache } from "../../api/media";

export function useAuth() {
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(TOKEN_STORAGE_KEY));
  const [registerMode, setRegisterMode] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    function handleExpired() {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      setToken(null);
      setRegisterMode(false);
      setError("登录已过期，请重新登录");
    }
    window.addEventListener(AUTH_EXPIRED_EVENT, handleExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, handleExpired);
  }, []);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    setBusy(true);
    setError("");
    try {
      const result = await authenticate(registerMode ? "register" : "login", email, password);
      sessionStorage.setItem(TOKEN_STORAGE_KEY, result.access_token);
      setToken(result.access_token);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function logout() {
    clearMediaCache();
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setRegisterMode(false);
    setError("");
  }

  function toggleMode() {
    setRegisterMode(prev => !prev);
    setError("");
  }

  function setMode(nextRegister: boolean) {
    setRegisterMode(nextRegister);
    setError("");
  }

  return { token, registerMode, busy, error, submitAuth, logout, toggleMode, setMode };
}
