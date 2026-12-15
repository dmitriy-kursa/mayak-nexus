import React from "react";

export default function AdminExitLink() {
  return (
    <a
      href="/"
      style={{
        display: "flex",
        alignItems: "center",
        gap: "8px",
        margin: "16px 0 0",
        padding: "9px 12px",
        border: "1px solid currentColor",
        borderRadius: "4px",
        color: "inherit",
        fontSize: "13px",
        lineHeight: 1.2,
        opacity: 0.85,
        textDecoration: "none",
      }}
    >
      <span aria-hidden="true">←</span>
      Вернуться на сайт
    </a>
  );
}
