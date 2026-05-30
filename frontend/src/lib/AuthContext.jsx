import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from "react";
import api, { BACKEND_URL } from "./api";
import { t as tr } from "./i18n";

const AuthCtx = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [lang, setLang] = useState(() => localStorage.getItem("qa_lang") || "ar");
  const [notifications, setNotifications] = useState([]);
  const wsRef = useRef(null);

  const applyDir = useCallback((l) => {
    document.documentElement.dir = l === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = l;
  }, []);

  useEffect(() => { applyDir(lang); localStorage.setItem("qa_lang", lang); }, [lang, applyDir]);

  const t = useCallback((k) => tr(lang, k), [lang]);

  const fetchNotifs = useCallback(async () => {
    try {
      const { data } = await api.get("/notifications");
      setNotifications(data);
    } catch { /* ignore */ }
  }, []);

  const connectWS = useCallback((token) => {
    if (wsRef.current) { try { wsRef.current.close(); } catch {} }
    const wsUrl = (BACKEND_URL.replace(/^http/, "ws")) + `/api/ws?token=${encodeURIComponent(token)}`;
    try {
      const ws = new WebSocket(wsUrl);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.event === "notification") {
            setNotifications((prev) => [msg.data, ...prev]);
          }
        } catch {}
      };
      ws.onclose = () => { wsRef.current = null; };
      wsRef.current = ws;
    } catch {}
  }, []);

  useEffect(() => {
    const tok = localStorage.getItem("qa_token");
    if (!tok) { setReady(true); return; }
    api.get("/auth/me").then(({ data }) => {
      setUser(data);
      if (data?.language) setLang(data.language);
      connectWS(tok);
      fetchNotifs();
    }).catch(() => {
      localStorage.removeItem("qa_token");
    }).finally(() => setReady(true));
  }, [connectWS, fetchNotifs]);

  const login = async (email, password) => {
    const { data } = await api.post("/auth/login", { email, password });
    localStorage.setItem("qa_token", data.token);
    setUser(data.user);
    if (data.user.language) setLang(data.user.language);
    connectWS(data.token);
    fetchNotifs();
    return data.user;
  };

  const logout = async () => {
    try { await api.post("/auth/logout"); } catch {}
    localStorage.removeItem("qa_token");
    setUser(null);
    setNotifications([]);
    if (wsRef.current) { try { wsRef.current.close(); } catch {} }
  };

  const updateLanguage = async (l) => {
    setLang(l);
    if (user) {
      try { await api.patch(`/users/${user.id}`, { language: l }); } catch {}
    }
  };

  const markAllRead = async () => {
    try { await api.post("/notifications/read-all"); } catch {}
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  return (
    <AuthCtx.Provider value={{
      user, ready, lang, t, setLang: updateLanguage,
      login, logout, notifications, fetchNotifs, markAllRead,
    }}>
      {children}
    </AuthCtx.Provider>
  );
};

export const useAuth = () => useContext(AuthCtx);
