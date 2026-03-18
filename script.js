document.addEventListener("DOMContentLoaded", () => {
  const year = document.querySelector("#year");
  if (year) {
    year.textContent = new Date().getFullYear();
  }

  const items = document.querySelectorAll(".reveal");
  items.forEach((item, index) => {
    setTimeout(() => item.classList.add("show"), 100 * index);
  });

  const anchors = document.querySelectorAll('a[href^="#"]');
  anchors.forEach((anchor) => {
    anchor.addEventListener("click", (event) => {
      const href = anchor.getAttribute("href");
      if (!href || href === "#") {
        return;
      }

      const target = document.querySelector(href);
      if (!target) {
        return;
      }

      event.preventDefault();
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  const form = document.querySelector("#quoteForm");
  const status = document.querySelector("#formStatus");

  if (!form || !status) {
    return;
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const data = new FormData(form);
    const nombre = String(data.get("nombre") || "").trim();
    const telefono = String(data.get("telefono") || "").trim();
    const red = String(data.get("red") || "").trim();
    const servicio = String(data.get("servicio") || "").trim();
    const mensaje = String(data.get("mensaje") || "").trim();

    if (!nombre || !telefono || !red || !servicio) {
      status.textContent = "Por favor completa los campos obligatorios.";
      return;
    }

    status.textContent = "¡Perfecto! Te estamos llevando a WhatsApp para finalizar.";

    const finalMessage = `Hola, soy ${nombre}. Mi WhatsApp es ${telefono}. Quiero cotizar ${servicio} para ${red}. Mensaje: ${mensaje || "Sin mensaje adicional"}.`;
    const waUrl = `https://wa.me/573001112233?text=${encodeURIComponent(finalMessage)}`;

    window.open(waUrl, "_blank", "noopener,noreferrer");
  });
});
