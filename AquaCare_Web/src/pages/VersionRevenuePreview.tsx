import { useState } from 'react'
import type { AnnualDashboardData } from './adminAnnualData'

const monthNames = ['Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6', 'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12']
const versions = ['V1', 'V2', 'V3', 'V4'] as const
const money = (value: number) => `${new Intl.NumberFormat('vi-VN').format(value)} ₫`
const percent = (value: number | null) =>
  value === null ? '—' : `${value > 0 ? '+' : ''}${value.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`

export default function VersionRevenuePreview({ data, onYearChange }: {
  data: AnnualDashboardData
  onYearChange: (year: number) => void
}) {
  const [month, setMonth] = useState(new Date().getMonth())
  const availableMonths = data.months.filter(row => row.revenue !== null).map(row => row.month - 1)
  const selectedMonth = availableMonths.includes(month) ? month : (availableMonths[availableMonths.length - 1] ?? 0)
  const monthlyVersions = data.byVersion.find(row => row.month === selectedMonth + 1)?.versions
  const rows = versions.map(version => ({ version, revenue: monthlyVersions?.[version] ?? 0 }))
  const total = rows.reduce((sum, row) => sum + row.revenue, 0)
  const highest = Math.max(...rows.map(row => row.revenue))
  const peak = data.highlights

  return (
    <div className="ao-band-grid ao-band-grid--equal">
      <section className="ao-panel">
        <div className="ao-panel__header">
          <div>
            <h3>Doanh thu theo phiên bản phần cứng</h3>
            <p>Phân bổ đơn đã giao từ V1 đến V4 trong {monthNames[selectedMonth].toLowerCase()} năm {data.year}</p>
          </div>
          <div className="ao-filters">
            <label className="ao-filter-label">
              Tháng
              <select
                value={selectedMonth}
                onChange={event => setMonth(Number(event.target.value))}
                aria-label="Chọn tháng doanh thu theo phiên bản"
              >
                {availableMonths.map(index => (
                  <option key={index} value={index}>{monthNames[index]}</option>
                ))}
              </select>
            </label>
            <label className="ao-filter-label">
              Năm
              <select
                value={data.year}
                onChange={event => onYearChange(Number(event.target.value))}
                aria-label="Chọn năm doanh thu theo phiên bản"
              >
                {data.availableYears.map(value => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="ao-table-wrap">
          <table className="ao-table ao-table--compact">
            <thead>
              <tr>
                <th>Phiên bản</th>
                <th>Doanh thu</th>
                <th>Tỷ trọng</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const share = total > 0 ? (row.revenue / total) * 100 : 0
                const isTop = total > 0 && row.revenue === highest
                return (
                  <tr key={row.version} className={isTop ? 'ao-version-row--top' : ''}>
                    <th>
                      AquaCare {row.version}
                      {isTop && <span className="ao-version-badge">Cao nhất</span>}
                    </th>
                    <td>{money(row.revenue)}</td>
                    <td>
                      <span className="ao-share-cell">
                        <span className="ao-share-bar" aria-hidden="true">
                          <i style={{ width: `${share}%` }} />
                        </span>
                        {total > 0 ? `${share.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : '—'}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <th>Tổng thiết bị</th>
                <td>{money(total)}</td>
                <td>{total > 0 ? '100%' : '—'}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section className="ao-panel">
        <div className="ao-panel__header">
          <div>
            <h3>Điểm nổi bật năm {data.year}</h3>
            <p>Tổng kết các mốc doanh thu và biên độ tăng trưởng theo tháng</p>
          </div>
        </div>

        <div className="ao-highlights-grid">
          <div className="ao-highlight-item">
            <span>Doanh thu tháng cao nhất</span>
            <strong>{money(peak.peakMonthlyRevenue)}</strong>
          </div>
          <div className="ao-highlight-item">
            <span>Tháng đạt đỉnh doanh thu</span>
            <strong>{peak.peakMonth === null ? '—' : `${monthNames[peak.peakMonth - 1]}/${data.year}`}</strong>
          </div>
          <div className="ao-highlight-item">
            <span>Mức tăng trưởng cao nhất</span>
            <strong className="ao-pos">{percent(peak.maxGrowthPercent)}</strong>
          </div>
          <div className="ao-highlight-item">
            <span>Mức giảm mạnh nhất</span>
            <strong className="ao-neg">{percent(peak.maxDeclinePercent)}</strong>
          </div>
        </div>
      </section>
    </div>
  )
}
