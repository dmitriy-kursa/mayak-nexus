import React from "react";
export default function AdminExitLink() {
  return (
    <nav aria-label="Переходы Маяка" className="mayak-links">
      <strong>Маяк Междумирья</strong>
      <a href="/workspace/manage">← Управление архивом</a>
      <a href="/review">Очередь заявок</a>
      <a href="/">На сайт ↗</a>
    </nav>
  );
}
