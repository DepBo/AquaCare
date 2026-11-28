import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { AnnualDashboardData } from './adminAnnualData'

const monthNames = ['Th1', 'Th2', 'Th3', 'Th4', 'Th5', 'Th6', 'Th7', 'Th8', 'Th9', 'Th10', 'Th11', 'Th12']
const currency = (value: number) => `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(value)} ₫`
const axisMoney = (value: number) => `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value / 1000000)}tr`

export default function MonthlyRevenuePreview({ data, onYearChange }: {
  data: AnnualDashboardData
  onYearChange: (year: number) => void
}) {
  const rows = data.months.map(row => ({ ...row, label: monthNames[row.month - 1] }))
  const annualTotal = rows.reduce((sum, row) => sum + (row.revenue ?? 0), 0)

  return (
    <section className="ao-panel">
      <div className="ao-panel__header">
        <div>
          <h3>Doanh thu theo tháng trong năm {data.year}</h3>
          <p>Đơn đã giao theo ngày tạo đơn (giờ Việt Nam), kèm đường trung bình động 3 tháng</p>
        </div>
        <div className="ao-filters">
          <label className="ao-filter-label">
            Năm
            <select
              value={data.year}
              onChange={event => onYearChange(Number(event.target.value))}
              aria-label="Chọn năm xu hướng doanh thu"
            >
              {data.availableYears.map(value => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="ao-chart-scroll">
        <div
          className="ao-line-chart"
          role="img"
          aria-label={`Biểu đồ doanh thu tháng 1 đến tháng 12 năm ${data.year} và trung bình động 3 tháng`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 14, right: 14, left: 0, bottom: 2 }}>
              <CartesianGrid stroke="var(--ao-line)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={{ fill: 'var(--ao-ink-muted)', fontSize: 11.5 }} tickLine={false} axisLine={false} interval={0} />
              <YAxis tickFormatter={axisMoney} tick={{ fill: 'var(--ao-ink-muted)', fontSize: 11.5 }} tickLine={false} axisLine={false} width={52} />
              <Tooltip
                formatter={(value, name) => [currency(Number(value)), String(name)]}
                contentStyle={{
                  borderRadius: 10,
                  border: '1px solid var(--ao-line-strong)',
                  background: 'var(--ao-surface)',
                  color: 'var(--ao-ink)',
                  fontSize: 12.5,
                }}
              />
              <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
              <Line
                type="monotone"
                dataKey="revenue"
                name="Doanh thu tháng"
                stroke="var(--ao-sea)"
                strokeWidth={2.75}
                dot={{ r: 3.5, fill: 'var(--ao-sea)', strokeWidth: 0 }}
                activeDot={{ r: 5.5 }}
              />
              <Line
                type="monotone"
                dataKey="movingAverage"
                name="Trung bình động 3 tháng"
                stroke="var(--ao-slate)"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
                activeDot={{ r: 4.5 }}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="ao-table-wrap">
        <table className="ao-table">
          <thead>
            <tr>
              <th>Tháng</th>
              <th>Doanh thu</th>
              <th>Thay đổi so với tháng trước</th>
              <th>Trung bình động 3 tháng</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.month}>
                <th>{row.label}/{data.year}</th>
                <td>{row.revenue === null ? '—' : currency(row.revenue)}</td>
                <td className={row.growthPercent === null ? '' : row.growthPercent < 0 ? 'ao-neg' : 'ao-pos'}>
                  {row.growthPercent === null
                    ? '—'
                    : `${row.growthPercent > 0 ? '+' : ''}${row.growthPercent.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`}
                </td>
                <td>{row.movingAverage === null ? '—' : currency(row.movingAverage)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>Tổng cả năm {data.year}</th>
              <td>{currency(annualTotal)}</td>
              <td>—</td>
              <td>—</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  )
}
