import React from "react";
import { Box, Typography } from "@mui/material";

const pad = (n) => `#${String(n).padStart(4, "0")}`;

/** Break a notification sentence into a short headline, detail lines and an optional note. */
export const parseNotificationText = (raw) => {
  const text = String(raw || "").replace(/\s+/g, " ").trim();
  let m;
  if ((m = text.match(/^(.+?) forwarded ticket #(\d+)(?: "(.*?)")? to you\.(?: Note: (.*))?$/i)))
    return { title: "Ticket forwarded to you", lines: [[pad(m[2]), m[3]].filter(Boolean).join("  ·  "), `From ${m[1]}`], note: m[4] || "" };
  if ((m = text.match(/^Greetings\. Your ticket #(\d+) is now being forwarded to (.+?) for further assistance\.(?: (.*))?$/i)))
    return { title: "Your ticket is being forwarded", lines: [pad(m[1]), `Now handled by ${m[2]}`], note: m[3] || "" };
  if ((m = text.match(/^Your ticket #(\d+) has been forwarded to (.+?) for further assistance\.?$/i)))
    return { title: "Ticket forwarded", lines: [pad(m[1]), `Now handled by ${m[2]}`], note: "" };
  if ((m = text.match(/^Your ticket #(\d+) has been returned/i)))
    return { title: "Ticket returned to the queue", lines: [pad(m[1])], note: "" };
  if ((m = text.match(/^(.+?) opened a ticket(?: — (.*?))?\.?$/i)))
    return { title: "New support ticket", lines: [m[2], `From ${m[1]}`].filter(Boolean), note: "" };
  if ((m = text.match(/^New reply from (.+?)\.?$/i)))
    return { title: "New reply on a ticket", lines: [`From ${m[1]}`], note: "" };
  if ((m = text.match(/^New message from (.+?)\.(?: Click to view\.?)?$/i)))
    return { title: "New message", lines: [`From ${m[1]}`], note: "" };
  if ((m = text.match(/^Admin (.+?) (?:has responded to|replied to) your ticket\./i)))
    return { title: "Reply from support", lines: [`From ${m[1]}`], note: "" };
  if ((m = text.match(/^Your ticket #(\d+) has been received by (.+?)\.?$/i)))
    return { title: "Ticket received", lines: [pad(m[1]), `Now with ${m[2]}`], note: "" };
  if ((m = text.match(/^Your ticket is now being processed by (.+?)\.?$/i)))
    return { title: "Ticket is being processed", lines: [`By ${m[1]}`], note: "" };
  if ((m = text.match(/^Your ticket has been (resolved|marked as replied) by (.+?)\.?$/i)))
    return { title: m[1] === "resolved" ? "Ticket resolved" : "Ticket replied", lines: [`By ${m[2]}`], note: "" };
  const first = text.match(/^(.+?[.!?])(?:\s+(.*))?$/);
  const title = (first ? first[1] : text).replace(/\.$/, "");
  const rest = (first?.[2] || "").replace(/\s*Click to view( details| response)?\.?$/i, "").trim();
  return { title, lines: rest ? [rest] : [], note: "" };
};

const clamp = { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" };

/** Headline on top, details underneath, any note as a quoted line. */
export default function NotificationText({ text, isRead, T }) {
  const { title, lines, note } = parseNotificationText(text);
  return (
    <Box>
      <Typography sx={{ fontSize: "0.82rem", fontWeight: isRead ? 500 : 700, color: T.text, lineHeight: 1.35 }}>{title}</Typography>
      {lines.map((l, i) => (
        <Typography key={i} sx={{ fontSize: "0.74rem", color: T.muted, lineHeight: 1.45, mt: i === 0 ? 0.35 : 0.1, ...clamp }}>{l}</Typography>
      ))}
      {note && (
        <Typography sx={{ mt: 0.7, pl: 1.1, borderLeft: `2px solid ${T.accentBorder}`, fontSize: "0.72rem", fontStyle: "italic", color: T.muted, lineHeight: 1.45, ...clamp }}>{note}</Typography>
      )}
    </Box>
  );
}
