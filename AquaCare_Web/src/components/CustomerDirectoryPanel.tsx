import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Cpu, Droplets, Mail, Phone, RefreshCw, Search, X } from 'lucide-react'
import './CustomerDirectoryPanel.css'

interface SpeciesThreshold {
  species_name: string
  temp_min: number | null
  temp_max: number | null
  ph_min: number | null
  ph_max: number | null
  tds_min: number | null
  tds_max: number | null
}

interface TankDevice {
  id: number
  tank_id: number | null
  mac_address: string
  firmware_version: string | null
  is_active: boolean | null
  is_simulator: boolean | null
  last_seen: string | null
  relay_pump_state: boolean | null
  relay_aerator_state: boolean | null
  relay_light_state: boolean | null
}

interface CustomerTank {
  id: number
  user_id: string
  tank_name: string
  water_volume_liter: number | null
  created_at: string
  species: SpeciesThreshold | null
  devices: TankDevice[]
}

interface CustomerRecord {
  id: string
  full_name: string | null
  email: string | null
  phone: string | null
  address: string | null
  avatar_url: string | null
  created_at: string
  tanks: CustomerTank[]
}

interface TelemetryReading {
  device_id: number
  temp: number | null
  ph: number | null
  tds: number | null
  water_level_ok: boolean | null
  recorded_at: string | null
  created_at: string | null
}

const PAGE_SIZE = 15

const formatDateTime = (value: string | null | undefined) => {
  if (!value) return 'Chưa có'
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value))
}

const formatDate = (value: string | null | undefined) => {
  if (!value) return '—'
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value))
}

const initialsOf = (name: string | null | undefined, email: string | null | undefined) => {
  const src = (name || email || 'U').trim()
  const parts = src.split(/\s+/)
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  return src.slice(0, 2).toUpperCase()
}

export default function CustomerDirectoryPanel({ supabase }: { supabase: SupabaseClient }) {
  const [customers, setCustomers] = useState<CustomerRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'has_tank' | 'no_tank' | 'has_device'>('all')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<CustomerRecord | null>(null)
  const [telemetryByDevice, setTelemetryByDevice] = useState<Record<number, TelemetryReading | null>>({})
  const [telemetryLoading, setTelemetryLoading] = useState(false)

  const loadDirectory = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [usersRes, tanksRes, devicesRes] = await Promise.all([
        supabase
          .from('users')
          .select('id, full_name, email, phone, address, avatar_url, created_at')
          .eq('role', 'user')
          .order('created_at', { ascending: false }),
        supabase
          .from('tanks')
          .select('id, user_id, tank_name, water_volume_liter, created_at, fish_species(species_name, temp_min, temp_max, ph_min, ph_max, tds_min, tds_max)')
          .order('created_at', { ascending: false }),
        supabase
          .from('devices')
          .select('id, tank_id, mac_address, firmware_version, is_active, is_simulator, last_seen, relay_pump_state, relay_aerator_state, relay_light_state')
          .not('tank_id', 'is', null),
      ])

      if (usersRes.error) throw new Error(`Không tải được danh sách người dùng: ${usersRes.error.message}`)
      if (tanksRes.error) throw new Error(`Không tải được danh sách bể cá: ${tanksRes.error.message}`)
      if (devicesRes.error) throw new Error(`Không tải được danh sách thiết bị: ${devicesRes.error.message}`)

      const devicesByTank = new Map<number, TankDevice[]>()
      for (const dev of (devicesRes.data || []) as TankDevice[]) {
        if (dev.tank_id == null) continue
        const list = devicesByTank.get(dev.tank_id) || []
        list.push(dev)
        devicesByTank.set(dev.tank_id, list)
      }

      const tanksByUser = new Map<string, CustomerTank[]>()
      for (const raw of (tanksRes.data || []) as any[]) {
        const speciesData = Array.isArray(raw.fish_species) ? raw.fish_species[0] : raw.fish_species
        const tank: CustomerTank = {
          id: raw.id,
          user_id: raw.user_id,
          tank_name: raw.tank_name,
          water_volume_liter: raw.water_volume_liter,
          created_at: raw.created_at,
          species: speciesData || null,
          devices: devicesByTank.get(raw.id) || [],
        }
        const list = tanksByUser.get(raw.user_id) || []
        list.push(tank)
        tanksByUser.set(raw.user_id, list)
      }

      const merged: CustomerRecord[] = ((usersRes.data || []) as any[]).map(u => ({
        id: u.id,
        full_name: u.full_name,
        email: u.email,
        phone: u.phone,
        address: u.address,
        avatar_url: u.avatar_url,
        created_at: u.created_at,
        tanks: tanksByUser.get(u.id) || [],
      }))

      setCustomers(merged)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được dữ liệu người dùng.')
    } finally {
      setLoading(false)
    }
  }, [supabase])

  useEffect(() => {
    void loadDirectory()
  }, [loadDirectory])

  // Load latest telemetry for the selected customer's attached devices
  useEffect(() => {
    if (!selected) return
    const deviceIds = selected.tanks.flatMap(t => t.devices.map(d => d.id))
    if (deviceIds.length === 0) {
      setTelemetryByDevice({})
      return
    }
    let cancelled = false
    setTelemetryLoading(true)
    Promise.all(
      deviceIds.map(async id => {
        const { data } = await supabase
          .from('telemetry_logs')
          .select('device_id, temp, ph, tds, water_level_ok, recorded_at, created_at')
          .eq('device_id', id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        return [id, (data as TelemetryReading | null) ?? null] as const
      })
    )
      .then(entries => {
        if (!cancelled) setTelemetryByDevice(Object.fromEntries(entries))
      })
      .finally(() => {
        if (!cancelled) setTelemetryLoading(false)
      })
    return () => { cancelled = true }
  }, [selected, supabase])

  const summary = useMemo(() => {
    const withTanks = customers.filter(c => c.tanks.length > 0).length
    const totalTanks = customers.reduce((sum, c) => sum + c.tanks.length, 0)
    const attachedDevices = customers.reduce(
      (sum, c) => sum + c.tanks.reduce((tSum, t) => tSum + t.devices.length, 0),
      0
    )
    return { total: customers.length, withTanks, totalTanks, attachedDevices }
  }, [customers])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return customers.filter(c => {
      const hasDevice = c.tanks.some(t => t.devices.length > 0)
      if (filter === 'has_tank' && c.tanks.length === 0) return false
      if (filter === 'no_tank' && c.tanks.length > 0) return false
      if (filter === 'has_device' && !hasDevice) return false
      if (!q) return true
      const haystack = [
        c.full_name || '',
        c.email || '',
        c.phone || '',
        c.address || '',
        ...c.tanks.map(t => t.tank_name),
        ...c.tanks.flatMap(t => t.devices.map(d => d.mac_address)),
      ].join(' ').toLowerCase()
      return haystack.includes(q)
    })
  }, [customers, search, filter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  useEffect(() => {
    setPage(1)
  }, [search, filter])

  return (
    <div className="cd-root">
      {/* Summary Ledger Strip */}
      <div className="cd-summary" aria-label="Thống kê người dùng và bể cá">
        <div className="cd-summary__cell">
          <span>Tổng người dùng</span>
          <strong>{summary.total}</strong>
        </div>
        <div className="cd-summary__cell">
          <span>Đã tạo bể cá</span>
          <strong>{summary.withTanks}</strong>
        </div>
        <div className="cd-summary__cell">
          <span>Tổng bể đang theo dõi</span>
          <strong>{summary.totalTanks}</strong>
        </div>
        <div className="cd-summary__cell">
          <span>Thiết bị đang gắn bể</span>
          <strong>{summary.attachedDevices}</strong>
        </div>
      </div>

      {/* Main Directory Table */}
      <section className="cd-card">
        <div className="cd-toolbar">
          <span className="cd-toolbar__title">Danh bạ người dùng ({filtered.length})</span>
          <div className="cd-toolbar__controls">
            <div className="cd-search-wrap">
              <Search size={14} />
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Tìm tên, email, SĐT, tên bể hoặc MAC..."
                aria-label="Tìm kiếm người dùng"
              />
            </div>
            <select
              className="cd-select"
              value={filter}
              onChange={e => setFilter(e.target.value as any)}
              aria-label="Lọc trạng thái bể cá"
            >
              <option value="all">Tất cả người dùng</option>
              <option value="has_tank">Đã tạo bể cá</option>
              <option value="no_tank">Chưa tạo bể</option>
              <option value="has_device">Có thiết bị gắn bể</option>
            </select>
            <button
              type="button"
              className="cd-refresh-btn"
              onClick={() => void loadDirectory()}
              disabled={loading}
            >
              <RefreshCw size={13} className={loading ? 'spinning' : ''} />
              Làm mới
            </button>
          </div>
        </div>

        {error && <div className="cd-error" role="alert">{error}</div>}

        <div className="cd-table-wrap">
          <table className="cd-table">
            <thead>
              <tr>
                <th>Người dùng</th>
                <th>Thông tin liên hệ</th>
                <th>Bể cá đang quản lý</th>
                <th>Thiết bị gắn bể</th>
                <th style={{ textAlign: 'right' }}>Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {loading && customers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="cd-empty">Đang tải danh sách người dùng...</td>
                </tr>
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={5} className="cd-empty">Không tìm thấy người dùng phù hợp.</td>
                </tr>
              ) : (
                paginated.map(customer => {
                  const allDevices = customer.tanks.flatMap(t => t.devices)
                  return (
                    <tr key={customer.id} onClick={() => setSelected(customer)}>
                      <td>
                        <div className="cd-user-cell">
                          {customer.avatar_url ? (
                            <img src={customer.avatar_url} alt="" className="cd-avatar" />
                          ) : (
                            <div className="cd-avatar cd-avatar--initials">
                              {initialsOf(customer.full_name, customer.email)}
                            </div>
                          )}
                          <div>
                            <span className="cd-user-name">{customer.full_name || 'Chưa đặt tên'}</span>
                            <span className="cd-sub">Tham gia {formatDate(customer.created_at)}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="cd-contact-line">
                          <Mail size={13} />
                          <span>{customer.email || 'Chưa có email'}</span>
                        </div>
                        <div className="cd-contact-line">
                          <Phone size={13} />
                          <span>{customer.phone || 'Chưa cập nhật SĐT'}</span>
                        </div>
                      </td>
                      <td>
                        {customer.tanks.length === 0 ? (
                          <span className="cd-pill">Chưa tạo bể</span>
                        ) : (
                          <div className="cd-tank-tags">
                            {customer.tanks.slice(0, 2).map(tank => (
                              <span key={tank.id} className="cd-pill cd-pill--sea">
                                <Droplets size={11} />
                                {tank.tank_name}
                                {tank.water_volume_liter ? ` (${tank.water_volume_liter}L)` : ''}
                              </span>
                            ))}
                            {customer.tanks.length > 2 && (
                              <span className="cd-pill">+{customer.tanks.length - 2} bể</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td>
                        {allDevices.length === 0 ? (
                          <span className="cd-sub">Chưa gắn thiết bị</span>
                        ) : (
                          <div className="cd-tank-tags">
                            {allDevices.slice(0, 2).map(dev => (
                              <span key={dev.id} className="cd-pill">
                                <Cpu size={11} />
                                {dev.mac_address}
                                {dev.firmware_version ? ` (${dev.firmware_version})` : ''}
                              </span>
                            ))}
                            {allDevices.length > 2 && (
                              <span className="cd-pill">+{allDevices.length - 2}</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="cd-detail-btn"
                          onClick={e => { e.stopPropagation(); setSelected(customer) }}
                        >
                          Xem chi tiết
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {filtered.length > PAGE_SIZE && (
          <div className="cd-pagination">
            <span>
              Hiển thị {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} trên {filtered.length} người dùng
            </span>
            <div className="cd-pagination__btns">
              <button type="button" disabled={safePage <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>
                Trước
              </button>
              <span>Trang {safePage}/{totalPages}</span>
              <button type="button" disabled={safePage >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>
                Sau
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Customer & Tanks Detail Modal */}
      {selected && (
        <div
          className="cd-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`Thông tin chi tiết ${selected.full_name || selected.email}`}
          onClick={() => setSelected(null)}
        >
          <div className="cd-modal" onClick={e => e.stopPropagation()}>
            <div className="cd-modal__header">
              <div>
                <h3>{selected.full_name || 'Chưa đặt tên'}</h3>
                <span className="cd-sub">Hồ sơ hỗ trợ khách hàng</span>
              </div>
              <button
                type="button"
                className="cd-modal__close"
                aria-label="Đóng cửa sổ"
                onClick={() => setSelected(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="cd-modal__body">
              <div>
                <h4 className="cd-section-title">Thông tin tài khoản</h4>
                <div className="cd-profile-grid">
                  <div className="cd-profile-item">
                    <span>Email</span>
                    <strong>{selected.email || 'Chưa có'}</strong>
                  </div>
                  <div className="cd-profile-item">
                    <span>Số điện thoại</span>
                    <strong>{selected.phone || 'Chưa cập nhật'}</strong>
                  </div>
                  <div className="cd-profile-item">
                    <span>Địa chỉ</span>
                    <strong>{selected.address || 'Chưa cập nhật'}</strong>
                  </div>
                  <div className="cd-profile-item">
                    <span>Ngày đăng ký</span>
                    <strong>{formatDateTime(selected.created_at)}</strong>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="cd-section-title">
                  Danh sách bể cá &amp; thông số kỹ thuật ({selected.tanks.length} bể)
                </h4>

                {selected.tanks.length === 0 ? (
                  <p className="cd-sub">Người dùng này chưa tạo bể cá nào.</p>
                ) : (
                  <div className="cd-tank-list">
                    {selected.tanks.map(tank => (
                      <article key={tank.id} className="cd-tank-card">
                        <div className="cd-tank-card__head">
                          <div>
                            <h4>{tank.tank_name}</h4>
                            <div className="cd-tank-card__meta">
                              Mã bể #{tank.id} · Tạo ngày {formatDateTime(tank.created_at)}
                            </div>
                          </div>
                          <div className="cd-specs-row">
                            <span className="cd-pill cd-pill--sea">
                              {tank.species?.species_name || 'Chưa chọn loài cá'}
                            </span>
                            <span className="cd-pill">
                              {tank.water_volume_liter ? `${tank.water_volume_liter} lít` : 'Chưa rõ thể tích'}
                            </span>
                          </div>
                        </div>

                        <div className="cd-tank-card__body">
                          {tank.species && (
                            <div className="cd-specs-row">
                              <span className="cd-pill">
                                Ngưỡng nhiệt: {tank.species.temp_min ?? '—'}–{tank.species.temp_max ?? '—'} °C
                              </span>
                              <span className="cd-pill">
                                Ngưỡng pH: {tank.species.ph_min ?? '—'}–{tank.species.ph_max ?? '—'}
                              </span>
                              <span className="cd-pill">
                                Ngưỡng TDS: {tank.species.tds_min ?? '—'}–{tank.species.tds_max ?? '—'} ppm
                              </span>
                            </div>
                          )}

                          {tank.devices.length === 0 ? (
                            <span className="cd-sub">Bể này chưa gắn thiết bị IoT.</span>
                          ) : (
                            tank.devices.map(dev => {
                              const reading = telemetryByDevice[dev.id]
                              return (
                                <div key={dev.id} style={{ display: 'grid', gap: 10 }}>
                                  <div className="cd-specs-row">
                                    <span className="cd-pill cd-pill--sea">MAC: {dev.mac_address}</span>
                                    <span className="cd-pill">{dev.firmware_version || 'Không rõ bản'}</span>
                                    <span className={`cd-pill ${dev.is_active ? 'cd-pill--sea' : 'cd-pill--amber'}`}>
                                      {dev.is_active ? 'Đang hoạt động' : 'Tạm dừng'}
                                    </span>
                                    <span className="cd-pill">
                                      {dev.is_simulator ? 'Mô phỏng (Simulator)' : 'Phần cứng thật'}
                                    </span>
                                  </div>

                                  <div className="cd-relay-row">
                                    <span>Trạng thái thiết bị:</span>
                                    <span className={`cd-pill ${dev.relay_pump_state ? 'cd-pill--sea' : ''}`}>
                                      Máy bơm: {dev.relay_pump_state ? 'Bật' : 'Tắt'}
                                    </span>
                                    <span className={`cd-pill ${dev.relay_aerator_state ? 'cd-pill--sea' : ''}`}>
                                      Sục oxy: {dev.relay_aerator_state ? 'Bật' : 'Tắt'}
                                    </span>
                                    <span className={`cd-pill ${dev.relay_light_state ? 'cd-pill--sea' : ''}`}>
                                      Đèn: {dev.relay_light_state ? 'Bật' : 'Tắt'}
                                    </span>
                                  </div>

                                  {telemetryLoading ? (
                                    <span className="cd-sub">Đang tải chỉ số cảm biến gần nhất...</span>
                                  ) : reading ? (
                                    <div>
                                      <div className="cd-telemetry-grid">
                                        <div className="cd-telemetry-box">
                                          <span>Nhiệt độ</span>
                                          <strong>{reading.temp != null ? `${reading.temp} °C` : '—'}</strong>
                                        </div>
                                        <div className="cd-telemetry-box">
                                          <span>Độ pH</span>
                                          <strong>{reading.ph != null ? reading.ph : '—'}</strong>
                                        </div>
                                        <div className="cd-telemetry-box">
                                          <span>TDS</span>
                                          <strong>{reading.tds != null ? `${reading.tds} ppm` : '—'}</strong>
                                        </div>
                                        <div className="cd-telemetry-box">
                                          <span>Mực nước</span>
                                          <strong>
                                            {reading.water_level_ok === null
                                              ? '—'
                                              : reading.water_level_ok
                                                ? 'Ổn định'
                                                : 'Thấp / Cảnh báo'}
                                          </strong>
                                        </div>
                                      </div>
                                      <span className="cd-sub" style={{ marginTop: 6 }}>
                                        Dữ liệu đo gần nhất: {formatDateTime(reading.recorded_at || reading.created_at)}
                                      </span>
                                    </div>
                                  ) : (
                                    <span className="cd-sub">Chưa có dữ liệu cảm biến nào từ thiết bị này.</span>
                                  )}
                                </div>
                              )
                            })
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
