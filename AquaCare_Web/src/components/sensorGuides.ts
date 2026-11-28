export type SensorGuideKey = 'ph' | 'temp' | 'tds' | 'waterLevel'

export interface SensorGuide {
  title: string
  subtitle: string
  meaning: string
  risk: string
  action: string
}

export const SENSOR_GUIDES: Record<SensorGuideKey, SensorGuide> = {
  ph: {
    title: 'Độ pH của nước',
    subtitle: 'Độ chua (axit) hoặc kiềm của nước trong bể',
    meaning: 'Cho biết nước đang nghiêng về tính axit (thấp), trung tính (7.0) hay kiềm (cao). Mỗi loài cá cảnh chỉ thích nghi tốt trong một khoảng pH nhất định.',
    risk: 'pH tăng hoặc giảm đột ngột dễ làm cá bị sốc nước, tuột nhớt, rách vây, bỏ ăn hoặc suy yếu hệ vi sinh lọc.',
    action: 'Thay từ từ 20–30% nước đã khử clo; kiểm tra vật liệu lọc (san hô vụn giúp tăng pH, lá bàng hoặc gỗ lũa giúp hạ pH nhẹ).',
  },
  temp: {
    title: 'Nhiệt độ nước (°C)',
    subtitle: 'Độ ấm hoặc lạnh của môi trường sống quanh cá',
    meaning: 'Cá là động vật biến nhiệt nên sức đề kháng, tốc độ tiêu hóa và lượng oxy hòa tan trong nước phụ thuộc trực tiếp vào nhiệt độ.',
    risk: 'Nước quá lạnh làm cá lờ đờ, dễ bị nấm trắng; nước quá nóng làm giảm oxy hòa tan khiến cá thở gấp, nổi đầu.',
    action: 'Bật sưởi điều nhiệt khi trời lạnh; tăng sục oxy, bật quạt làm mát mặt nước và tránh ánh nắng chiếu trực tiếp khi trời nóng.',
  },
  tds: {
    title: 'TDS (ppm)',
    subtitle: 'Tổng lượng chất rắn hòa tan trong nước',
    meaning: 'Đo tổng lượng khoáng chất, muối hòa tan, thức ăn thừa và chất thải phân hủy có trong nước (tính theo phần triệu — ppm).',
    risk: 'TDS tăng quá cao thường báo hiệu nước tích tụ nhiều chất thải hòa tan làm cá dễ stress; TDS quá thấp khiến cá thiếu khoáng chất cần thiết.',
    action: 'Hút cặn đáy, thay 20–30% nước định kỳ, vệ sinh bông lọc và giảm lượng thức ăn dư thừa mỗi bữa.',
  },
  waterLevel: {
    title: 'Mực nước bể cá',
    subtitle: 'Theo dõi mực nước an toàn chống cạn và chống tràn',
    meaning: 'Cảm biến kiểm tra mực nước thực tế trong bể có nằm trong mức an toàn để các thiết bị lọc, sưởi và máy bơm vận hành ổn định hay không.',
    risk: 'Mực nước tụt quá thấp có thể làm cháy máy bơm/sưởi hoặc giảm thể tích nước; nước quá đầy dễ tràn ra ngoài khi cấp nước.',
    action: 'Châm thêm nước đã khử clo khi báo cạn nước. Với phần cứng có cảm biến Y26, hệ thống sẽ tự ngắt máy bơm khi mực nước đạt ngưỡng đầy.',
  },
}
