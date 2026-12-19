"use client";

// Replaces the root layout when it fails, so it brings its own <html> and plain styles.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="uz">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100svh", textAlign: "center", padding: 24 }}>
        <main>
          <h1 style={{ fontSize: 24, fontWeight: 600, margin: "0 0 8px" }}>Sahifa ochilmadi</h1>
          <p style={{ color: "#6b7280", margin: "0 0 16px" }}>Kutilmagan xatolik yuz berdi. Qayta urinib ko‘ring.</p>
          <button type="button" onClick={reset} style={{ font: "inherit", padding: "8px 16px", borderRadius: 8, border: "1px solid #d1d5db", background: "#fff", cursor: "pointer" }}>
            Qayta urinish
          </button>
        </main>
      </body>
    </html>
  );
}
