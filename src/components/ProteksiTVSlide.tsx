import type { ProteksiRankingRow } from "../services/sheetsApi"

interface Props {
  period: "today" | "mtd"
  rows: ProteksiRankingRow[]
  loading: boolean
  error: string
}

export default function ProteksiTVSlide({
  period,
  rows,
  loading,
  error,
}: Props) {
  const title = period === "today" ? "PROTEKSI TODAY" : "PROTEKSI MTD"

  return (
    <section
      style={{
        display: "grid",
        gridTemplateRows: "auto minmax(0, 1fr)",
        height: "100%",
        minHeight: 0,
        overflow: "hidden",
        borderRadius: 12,
        border: "1px solid rgba(214,195,190,0.22)",
        background: "rgba(29,21,25,0.88)",
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "clamp(28px, 3vw, 44px) minmax(0, 1fr) clamp(90px, 9vw, 130px)",
          alignItems: "center",
          gap: 10,
          padding: "10px 16px",
          color: "#e4d8d5",
          background: "rgba(45,31,35,0.95)",
          borderBottom: "1px solid rgba(214,195,190,0.2)",
          fontSize: "clamp(11px, 0.9vw, 16px)",
          fontWeight: 900,
          letterSpacing: "0.04em",
        }}
      >
        <span>#</span>
        <span>{title} · NAMA / JOB TITLE / NIK</span>
        <span style={{ textAlign: "right" }}>CR PROTEKSI</span>
      </div>
      {rows.length === 0 ? (
        <div
          style={{
            display: "grid",
            placeItems: "center",
            padding: 18,
            color: error ? "#fecaca" : "#cbd5e1",
            fontSize: "clamp(14px, 1.1vw, 20px)",
            textAlign: "center",
          }}
        >
          {error
            ? `Gagal memuat data Proteksi: ${error}`
            : loading
              ? "Memuat data Proteksi..."
              : "Belum ada data Proteksi."}
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateRows: `repeat(${rows.length}, minmax(0, 1fr))`,
            gap: 3,
            padding: 7,
            minHeight: 0,
          }}
        >
          {rows.map((row, index) => {
            const isGood = row.percentage > 50

            return (
              <div
                key={`${row.values[0]}-${row.values[1]}-${index}`}
                style={{
                  display: "grid",
                  gridTemplateColumns: "clamp(28px, 3vw, 44px) minmax(0, 1fr) clamp(90px, 9vw, 130px)",
                  alignItems: "center",
                  gap: 10,
                  minWidth: 0,
                  padding: "2px 10px",
                  borderRadius: 7,
                  background: row.isKasir
                    ? "rgba(124,45,18,0.36)"
                    : "rgba(15,23,42,0.5)",
                }}
              >
                <span
                  style={{
                    color: row.isKasir ? "#fdba74" : "#cbd5e1",
                    fontSize: "clamp(10px, 0.8vw, 14px)",
                    fontWeight: 800,
                  }}
                >
                  {row.isKasir ? "—" : index + 1}
                </span>
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    color: "#f8fafc",
                    fontSize: "clamp(11px, 0.9vw, 16px)",
                    fontWeight: 800,
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {row.values[1] || "—"}
                  <span style={{ color: "#94a3b8", fontWeight: 500 }}>
                    {" "}· {row.values[2] || "—"} · NIK {row.values[0] || "—"}
                  </span>
                </span>
                <span
                  style={{
                    justifySelf: "end",
                    padding: "3px 8px",
                    borderRadius: 6,
                    background: isGood ? "rgba(22,101,52,0.55)" : "transparent",
                    color: isGood ? "#86efac" : "#e2e8f0",
                    fontSize: "clamp(11px, 1vw, 17px)",
                    fontWeight: 900,
                    whiteSpace: "nowrap",
                  }}
                >
                  {row.values[9] || "—"}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
