import { useCallback, useEffect, useState } from "react"
import {
  fetchProteksiRankings,
  type ProteksiRankings,
  type ProteksiRankingTable,
} from "../services/sheetsApi"

const BORDER = "#e8edf8"
const TEXT = "#1e293b"
const MUTED = "#64748b"

function RankingTable({
  title,
  table,
}: {
  title: string
  table: ProteksiRankingTable
}) {
  return (
    <section
      style={{
        background: "#fff",
        border: `1px solid ${BORDER}`,
        borderRadius: 16,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "16px 18px",
          borderBottom: `1px solid ${BORDER}`,
          fontSize: 16,
          fontWeight: 900,
          color: TEXT,
        }}
      >
        {title}
      </div>
      {table.rows.length === 0 ? (
        <div style={{ padding: 20, color: MUTED, fontSize: 13 }}>
          Belum ada data proteksi.
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table
            style={{
              width: "100%",
              minWidth: 900,
              borderCollapse: "collapse",
              fontSize: 12,
              textAlign: "left",
            }}
          >
            <thead>
              <tr style={{ background: "#f8fafc" }}>
                <th
                  style={{
                    padding: "11px 12px",
                    color: MUTED,
                    borderBottom: `1px solid ${BORDER}`,
                  }}
                >
                  #
                </th>
                {table.headers.map((header, index) => (
                  <th
                    key={`${header}-${index}`}
                    style={{
                      padding: "11px 12px",
                      color: MUTED,
                      whiteSpace: "nowrap",
                      borderBottom: `1px solid ${BORDER}`,
                    }}
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, rowIndex) => (
                <tr
                  key={`${row.values[0]}-${row.values[1]}-${rowIndex}`}
                  style={{
                    background: row.isKasir
                      ? "#fff7ed"
                      : row.percentage > 50
                        ? "#f0fdf4"
                        : "#fff",
                  }}
                >
                  <td
                    style={{
                      padding: "10px 12px",
                      color: row.isKasir ? "#c2410c" : "#0e7490",
                      fontWeight: 900,
                      borderBottom: `1px solid ${BORDER}`,
                    }}
                  >
                    {row.isKasir ? "—" : rowIndex + 1}
                  </td>
                  {row.values.map((value, valueIndex) => (
                    <td
                      key={`${valueIndex}-${value}`}
                      style={{
                        padding: "10px 12px",
                        color:
                          valueIndex === 9 && row.percentage > 50
                            ? "#15803d"
                            : valueIndex === 9
                              ? TEXT
                              : MUTED,
                        background:
                          valueIndex === 9 && row.percentage > 50
                            ? "#dcfce7"
                            : undefined,
                        fontWeight: valueIndex === 9 || row.isKasir ? 800 : 500,
                        whiteSpace: "nowrap",
                        borderBottom: `1px solid ${BORDER}`,
                      }}
                    >
                      {value || "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export default function ProteksiRanking() {
  const [rankings, setRankings] = useState<ProteksiRankings | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const loadRankings = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      setRankings(await fetchProteksiRankings())
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Gagal memuat data sheet PROTEKSI.",
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadRankings()
  }, [loadRankings])

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div>
          <div style={{ fontSize: 22, fontWeight: 900, color: TEXT }}>
            Ranking Proteksi
          </div>
          <div style={{ marginTop: 3, fontSize: 12, color: MUTED }}>
            Diurutkan berdasarkan persentase tertinggi; KASIR ditampilkan di bawah.
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadRankings()}
          disabled={loading}
          style={{
            border: `1px solid ${BORDER}`,
            borderRadius: 9,
            padding: "8px 12px",
            background: "#fff",
            color: TEXT,
            fontSize: 12,
            fontWeight: 800,
            cursor: loading ? "wait" : "pointer",
            whiteSpace: "nowrap",
          }}
        >
          {loading ? "Memuat..." : "Muat ulang"}
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          style={{
            padding: 14,
            borderRadius: 12,
            border: "1px solid #fecaca",
            background: "#fef2f2",
            color: "#b91c1c",
            fontSize: 13,
          }}
        >
          {error}
        </div>
      ) : loading && !rankings ? (
        <div style={{ padding: 24, color: MUTED, fontSize: 13 }}>
          Memuat ranking proteksi...
        </div>
      ) : rankings ? (
        <>
          <RankingTable title="Proteksi Today" table={rankings.today} />
          <RankingTable title="Proteksi MTD" table={rankings.mtd} />
        </>
      ) : null}
    </div>
  )
}
