import { useCallback, useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  Box, LayoutDashboard, RefreshCw, ShoppingBag, TrendingDown, TrendingUp, Users,
} from 'lucide-react'
import './AdminDashboardPreview.css'
import MonthlyRevenuePreview from './MonthlyRevenuePreview'
import VersionRevenuePreview from './VersionRevenuePreview'
import type { AnnualDashboardData } from './adminAnnualData'
import { API_URL } from '../config/api'

type AdminSection = 'orders' | 'devices' | 'staff' | 'subscriptions'
type RevenuePoint = { date: string; amount: number }
type DashboardData = {
  generatedAt: string
  revenue: {
    currentMonth: number; previousMonth: number; changePercent: number | null
    deliveredMonth: number; averageOrder: number; last7Days: number
    series7: RevenuePoint[]; series30: RevenuePoint[]
  }
  orders: { pending: number; packing: number; shipping: number; deliveredMonth: number }
  devices: { assigned: number }
  staff: { total: number }
  recentOrders: { id: number; status: string; createdAt: string }[]
}

const PREVIEW_ONLY = false
const demoDashboard = (): DashboardData => {
  const today = new Date()
  const series = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(today)
    date.setDate(today.getDate() - 29 + index)
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    return { date: day, amount: [950000, 0, 3700000, 1800000, 2400000, 0, 3700000][index % 7] }
  })
  return {
    generatedAt: today.toISOString(),
    revenue: {
      currentMonth: 12845000, previousMonth: 10450000, changePercent: 22.9,
      deliveredMonth: 4, averageOrder: 3211250, last7Days: 12550000,
      series7: series.slice(-7), series30: series,
    },
    orders: { pending: 5, packing: 3, shipping: 2, deliveredMonth: 4 },
    devices: { assigned: 12 },
    staff: { total: 6 },
    recentOrders: [
      { id: 27, status: 'delivered', createdAt: today.toISOString() },
      { id: 26, status: 'shipping', createdAt: today.toISOString() },
      { id: 25, status: 'pending', createdAt: today.toISOString() },
    ],
  }
}

const money = (value: number) => `${new Intl.NumberFormat('vi-VN').format(value)} ₫`
const dateLabel = (value: string) => new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh',
}).format(new Date(`${value}T00:00:00+07:00`))
const timeLabel = (value: string) => new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh',
}).format(new Date(value))

const statusLabel: Record<string, string> = {
  pending: 'Chờ duyệt',
  confirmed: 'Đã duyệt',
  approved: 'Đã duyệt',
  shipping: 'Đang giao',
  delivered: 'Đã giao',
  cancelled: 'Đã hủy',
}

export default function AdminDashboardPreview({ onNavigate, supabase }: {
  onNavigate: (section: AdminSection) => void
  supabase: SupabaseClient
}) {
  const [range, setRange] = useState<'7d' | '30d'>('7d')
  const [hoveredDay, setHoveredDay] = useState<RevenuePoint | null>(null)
  const [revenueYear, setRevenueYear] = useState(() =>
    Number(new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()))
  )
  const [annualData, setAnnualData] = useState<AnnualDashboardData | null>(null)
  const [annualLoading, setAnnualLoading] = useState(true)
  const [annualError, setAnnualError] = useState<string | null>(null)
  const [data, setData] = useState<DashboardData | null>(() => PREVIEW_ONLY ? demoDashboard() : null)
  const [loading, setLoading] = useState(!PREVIEW_ONLY)
  const [error, setError] = useState<string | null>(null)

  const loadDashboard = useCallback(async () => {
    if (PREVIEW_ONLY) return
    setLoading(true)
    setError(null)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token || localStorage.getItem('access_token')
      if (!token) throw new Error('Phiên đăng nhập đã hết hạn. Đăng nhập lại để tiếp tục.')
      const response = await fetch(`${API_URL}/api/admin/dashboard`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new Error('Không xác thực được quyền quản trị. Đăng nhập lại bằng tài khoản admin.')
        }
        if (response.status === 404) {
          throw new Error('Endpoint tổng quan admin chưa sẵn sàng trên backend.')
        }
        throw new Error(`Không tải được dữ liệu tổng quan (HTTP ${response.status}).`)
      }
      setData(await response.json() as DashboardData)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tải được dữ liệu tổng quan.')
    } finally {
      setLoading(false)
    }
  }, [supabase])

  useEffect(() => { if (!PREVIEW_ONLY) void loadDashboard() }, [loadDashboard])

  const loadAnnual = useCallback(async (signal?: AbortSignal) => {
    setAnnualLoading(true)
    setAnnualError(null)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token || localStorage.getItem('access_token')
      if (!token) throw new Error('Phiên đăng nhập đã hết hạn. Đăng nhập lại để tiếp tục.')
      const response = await fetch(`${API_URL}/api/admin/dashboard/annual?year=${revenueYear}`, {
        headers: { Authorization: `Bearer ${token}` }, signal,
      })
      if (!response.ok) throw new Error(`Không tải được doanh thu năm ${revenueYear} (HTTP ${response.status}).`)
      const annual = await response.json() as AnnualDashboardData
      if (!signal?.aborted) setAnnualData(annual)
    } catch (cause) {
      if (!signal?.aborted) setAnnualError(cause instanceof Error ? cause.message : 'Không tải được doanh thu theo năm.')
    } finally {
      if (!signal?.aborted) setAnnualLoading(false)
    }
  }, [revenueYear, supabase])

  useEffect(() => {
    const controller = new AbortController()
    void loadAnnual(controller.signal)
    return () => controller.abort()
  }, [loadAnnual])

  if (!data) {
    return (
      <div className="admin-overview">
        <div className="ao-state" role="status">
          <strong>{loading ? 'Đang tải dữ liệu tổng quan...' : 'Không thể hiển thị tổng quan'}</strong>
          {error && <p>{error}</p>}
          {!loading && (
            <button type="button" className="ao-inline-btn" onClick={() => void loadDashboard()}>
              <RefreshCw size={14} /> Tải lại
            </button>
          )}
        </div>
      </div>
    )
  }

  const revenue = data.revenue
  const sales = range === '7d' ? revenue.series7 : revenue.series30
  const chartMax = Math.max(1, ...sales.map(point => point.amount))
  const compareMax = Math.max(1, revenue.currentMonth, revenue.previousMonth)
  const change = revenue.changePercent
  const isNegative = change !== null && change < 0

  const orderStages = [
    { label: 'Chờ duyệt', count: data.orders.pending, tone: 'amber' },
    { label: 'Đang đóng gói', count: data.orders.packing, tone: 'blue' },
    { label: 'Đang giao', count: data.orders.shipping, tone: 'slate' },
    { label: 'Đã giao trong tháng', count: data.orders.deliveredMonth, tone: 'sea' },
  ] as const
  const totalPipelineOrders = Math.max(1, orderStages.reduce((sum, item) => sum + item.count, 0))

  return (
    <div className="admin-overview">
      <div className="ao-toolbar">
        <p className="ao-toolbar__summary">
          Doanh thu đơn đã giao, tiến độ xử lý đơn và thiết bị đang hoạt động trên toàn hệ thống.
        </p>
        <button
          type="button"
          className="ao-refresh"
          onClick={() => { void loadDashboard(); void loadAnnual() }}
          disabled={loading || annualLoading}
        >
          <RefreshCw size={13} className={loading || annualLoading ? 'spinning' : ''} />
          {loading ? 'Đang làm mới' : `Cập nhật lúc ${timeLabel(data.generatedAt)}`}
        </button>
      </div>

      {error && (
        <div className="ao-banner-error" role="alert">
          <span>{error}</span>
          <button type="button" className="ao-inline-btn" onClick={() => void loadDashboard()}>Thử lại</button>
        </div>
      )}

      {/* Band 1: Unified Financial & Operational Command Ledger */}
      <section className="ao-command" aria-label="Chỉ số doanh thu và vận hành">
        <div className="ao-hero">
          <div>
            <div className="ao-hero__top">
              <h2 className="ao-hero__title">Doanh thu tháng này</h2>
              <span className={`ao-delta ${change === null ? 'neutral' : isNegative ? 'negative' : ''}`}>
                {change !== null && (isNegative ? <TrendingDown size={14} /> : <TrendingUp size={14} />)}
                {change === null
                  ? 'Chưa có kỳ trước để so sánh'
                  : `${change > 0 ? '+' : ''}${change.toLocaleString('vi-VN')}% so với tháng trước`}
              </span>
            </div>
            <div className="ao-hero__figure">{money(revenue.currentMonth)}</div>
            <p className="ao-hero__caption">
              Tính trên đơn đã giao theo ngày tạo đơn, chưa đối soát thanh toán.
            </p>
          </div>

          <div className="ao-hero__footer">
            <div className="ao-hero__substats">
              <div className="ao-hero__substat">
                <span>Đơn đã giao trong tháng</span>
                <strong>{revenue.deliveredMonth} đơn</strong>
              </div>
              <div className="ao-hero__substat">
                <span>Giá trị trung bình mỗi đơn</span>
                <strong>{money(revenue.averageOrder)}</strong>
              </div>
            </div>

            <div className="ao-compare" aria-label="So sánh doanh thu tháng này và tháng trước">
              <div className="ao-compare__row">
                <span>Tháng trước</span>
                <div className="ao-compare__track">
                  <span className="ao-compare__fill" style={{ width: `${(revenue.previousMonth / compareMax) * 100}%` }} />
                </div>
                <span className="ao-compare__value">{money(revenue.previousMonth)}</span>
              </div>
              <div className="ao-compare__row ao-compare__row--current">
                <span>Tháng này</span>
                <div className="ao-compare__track">
                  <span className="ao-compare__fill" style={{ width: `${(revenue.currentMonth / compareMax) * 100}%` }} />
                </div>
                <span className="ao-compare__value">{money(revenue.currentMonth)}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="ao-ledger-grid">
          <button
            type="button"
            className={`ao-ledger-cell ${data.orders.pending > 0 ? 'ao-ledger-cell--attention' : ''}`}
            onClick={() => onNavigate('orders')}
          >
            <span className="ao-ledger-cell__label">
              Đơn chờ duyệt
              {data.orders.pending > 0 && <span className="ao-attention-dot" aria-label="Cần xử lý" />}
            </span>
            <strong className="ao-ledger-cell__value">{data.orders.pending}</strong>
            <span className="ao-ledger-cell__hint">
              {data.orders.pending > 0 ? 'Mở danh sách để duyệt' : 'Không có đơn tồn'}
            </span>
          </button>

          <button type="button" className="ao-ledger-cell" onClick={() => onNavigate('orders')}>
            <span className="ao-ledger-cell__label">Đơn đã giao</span>
            <strong className="ao-ledger-cell__value">{data.orders.deliveredMonth}</strong>
            <span className="ao-ledger-cell__hint">Hoàn tất trong tháng này</span>
          </button>

          <button type="button" className="ao-ledger-cell" onClick={() => onNavigate('devices')}>
            <span className="ao-ledger-cell__label">Thiết bị đã cấp</span>
            <strong className="ao-ledger-cell__value">{data.devices.assigned}</strong>
            <span className="ao-ledger-cell__hint">Đang gắn vào bể của khách</span>
          </button>

          <button type="button" className="ao-ledger-cell" onClick={() => onNavigate('staff')}>
            <span className="ao-ledger-cell__label">Nhân sự vận hành</span>
            <strong className="ao-ledger-cell__value">{data.staff.total}</strong>
            <span className="ao-ledger-cell__hint">Tài khoản đang hoạt động</span>
          </button>
        </div>
      </section>

      {/* Band 2: Daily Trend & Order Fulfillment */}
      <div className="ao-band-grid">
        <section className="ao-panel">
          <div className="ao-panel__header">
            <div>
              <h3>Xu hướng doanh thu theo ngày</h3>
              <p>
                {hoveredDay
                  ? `Ngày ${dateLabel(hoveredDay.date)}: ${money(hoveredDay.amount)}`
                  : 'Di chuột lên từng cột để xem giá trị chính xác'}
              </p>
            </div>
            <div className="ao-chart-controls">
              <div className="ao-segmented" role="group" aria-label="Khoảng thời gian biểu đồ">
                <button
                  type="button"
                  className={range === '7d' ? 'active' : ''}
                  onClick={() => { setRange('7d'); setHoveredDay(null) }}
                >
                  7 ngày
                </button>
                <button
                  type="button"
                  className={range === '30d' ? 'active' : ''}
                  onClick={() => { setRange('30d'); setHoveredDay(null) }}
                >
                  30 ngày
                </button>
              </div>
            </div>
          </div>

          <div
            className="ao-bars"
            role="img"
            aria-label={`Biểu đồ giá trị đơn đã giao ${range === '7d' ? '7' : '30'} ngày gần nhất`}
            onMouseLeave={() => setHoveredDay(null)}
          >
            {sales.map((point, index) => (
              <button
                type="button"
                className={`ao-bars__col ${point.amount > 0 ? 'ao-bars__col--nonzero' : ''} ${hoveredDay?.date === point.date ? 'active' : ''}`}
                key={point.date}
                onMouseEnter={() => setHoveredDay(point)}
                onFocus={() => setHoveredDay(point)}
                aria-label={`${dateLabel(point.date)}: ${money(point.amount)}`}
              >
                <span className="ao-bars__bar" style={{ height: `${(point.amount / chartMax) * 86}%` }} />
                <small>
                  {range === '7d' || index % 5 === 0 || index === sales.length - 1 ? dateLabel(point.date) : ''}
                </small>
              </button>
            ))}
          </div>
        </section>

        <section className="ao-panel">
          <div className="ao-panel__header">
            <div>
              <h3>Tiến độ xử lý đơn hàng</h3>
              <p>Phân bổ theo từng bước giao nhận</p>
            </div>
          </div>

          <div className="ao-stack-bar" aria-hidden="true">
            {orderStages.map(stage => stage.count > 0 && (
              <span
                key={stage.label}
                className={`ao-stack-seg ${stage.tone}`}
                style={{ width: `${(stage.count / totalPipelineOrders) * 100}%` }}
              />
            ))}
          </div>

          <div className="ao-order-list">
            {orderStages.map(stage => (
              <div className="ao-order-row" key={stage.label}>
                <span className="ao-order-row__left">
                  <span className={`ao-dot ${stage.tone}`} />
                  {stage.label}
                </span>
                <strong>{stage.count}</strong>
              </div>
            ))}
          </div>

          <button type="button" className="ao-action-link" onClick={() => onNavigate('orders')}>
            Mở danh sách đơn hàng
          </button>
        </section>
      </div>

      {/* Band 3 & 4: Annual Monthly Trend & Hardware Version Breakdown */}
      {annualData?.year === revenueYear && !annualLoading && !annualError ? (
        <>
          <MonthlyRevenuePreview data={annualData} onYearChange={setRevenueYear} />
          <VersionRevenuePreview data={annualData} onYearChange={setRevenueYear} />
        </>
      ) : (
        <section className="ao-state" role="status">
          <strong>{annualLoading ? `Đang tải doanh thu năm ${revenueYear}...` : `Không tải được doanh thu năm ${revenueYear}`}</strong>
          {annualError && <p>{annualError}</p>}
          {!annualLoading && (
            <button type="button" className="ao-inline-btn" onClick={() => void loadAnnual()}>
              <RefreshCw size={14} /> Tải lại
            </button>
          )}
        </section>
      )}

      {/* Band 5: Recent Orders & Direct Operations */}
      <div className="ao-band-grid">
        <section className="ao-panel">
          <div className="ao-panel__header">
            <div>
              <h3>Đơn hàng mới nhất</h3>
              <p>Bấm vào từng đơn để mở trang xử lý</p>
            </div>
          </div>
          <div className="ao-activity-list">
            {data.recentOrders.length === 0 && (
              <p className="ao-empty">Chưa có đơn hàng nào được ghi nhận.</p>
            )}
            {data.recentOrders.map(order => (
              <button
                type="button"
                className="ao-activity-row"
                key={order.id}
                onClick={() => onNavigate('orders')}
              >
                <strong>Đơn #{order.id}</strong>
                <span className={`ao-status-pill ${order.status}`}>
                  {statusLabel[order.status] || order.status}
                </span>
                <time>{timeLabel(order.createdAt)}</time>
              </button>
            ))}
          </div>
        </section>

        <section className="ao-panel">
          <div className="ao-panel__header">
            <div>
              <h3>Thao tác quản trị</h3>
              <p>Chuyển nhanh đến phân hệ cần xử lý</p>
            </div>
          </div>
          <div className="ao-shortcut-list">
            <button type="button" className="ao-shortcut-btn" onClick={() => onNavigate('orders')}>
              <span className="ao-shortcut-btn__left"><ShoppingBag size={16} /> Quản lý đơn hàng</span>
              <span className="ao-shortcut-btn__hint">{data.orders.pending} chờ duyệt</span>
            </button>
            <button type="button" className="ao-shortcut-btn" onClick={() => onNavigate('devices')}>
              <span className="ao-shortcut-btn__left"><Box size={16} /> Thiết bị và kho MAC</span>
              <span className="ao-shortcut-btn__hint">{data.devices.assigned} đã cấp</span>
            </button>
            <button type="button" className="ao-shortcut-btn" onClick={() => onNavigate('staff')}>
              <span className="ao-shortcut-btn__left"><Users size={16} /> Danh sách nhân viên</span>
              <span className="ao-shortcut-btn__hint">{data.staff.total} tài khoản</span>
            </button>
            <button type="button" className="ao-shortcut-btn" onClick={() => onNavigate('subscriptions')}>
              <span className="ao-shortcut-btn__left"><LayoutDashboard size={16} /> Cấu hình gói cước</span>
              <span className="ao-shortcut-btn__hint">Dịch vụ</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
