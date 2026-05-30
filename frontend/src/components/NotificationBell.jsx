import React, { useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "./ui/popover";

export default function NotificationBell() {
  const { notifications, markAllRead, t, lang } = useAuth();
  const [open, setOpen] = useState(false);
  const unread = notifications.filter((n) => !n.read).length;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          data-testid="notification-bell"
          className="relative p-2 border border-[var(--line)] rounded-[4px] hover:bg-[var(--bg)] transition-colors"
        >
          <Bell size={18} />
          {unread > 0 && (
            <span
              data-testid="notification-unread-badge"
              className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 bg-[var(--accent-qa)] text-white text-[10px] font-bold rounded-full grid place-items-center"
            >
              {unread}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align={lang === "ar" ? "start" : "end"}
        className="w-80 p-0 rounded-[4px] border-[var(--line)]"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--line)]">
          <div className="font-bold text-sm">{t("notifications")}</div>
          {unread > 0 && (
            <button
              onClick={markAllRead}
              data-testid="btn-mark-all-read"
              className="text-xs text-[var(--ink-soft)] hover:text-[var(--ink)] flex items-center gap-1"
            >
              <CheckCheck size={14} /> {t("markAllRead")}
            </button>
          )}
        </div>
        <div className="max-h-96 overflow-auto">
          {notifications.length === 0 && (
            <div className="px-4 py-6 text-center text-sm text-[var(--ink-soft)]">{t("noNotifications")}</div>
          )}
          {notifications.map((n) => (
            <div
              key={n.id}
              data-testid={`notif-${n.id}`}
              className={`px-4 py-3 border-b border-[var(--line)] text-sm ${!n.read ? "bg-[var(--bg)]" : ""}`}
            >
              <div className="flex items-center gap-2">
                <span className={`dot ${n.read ? "bg-zinc-300" : "bg-[var(--accent-qa)]"}`}></span>
                <div className="font-semibold">{n.title}</div>
              </div>
              <div className="text-[var(--ink-soft)] mt-1 text-xs">{n.message}</div>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
