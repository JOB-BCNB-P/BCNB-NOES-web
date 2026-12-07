// Admin navigation shared by admin pages.
export function adminNav(current) {
  return [
    { href: './', label: 'ภาพรวมระบบ', current: current === 'home' },
    { href: 'users.html', label: 'จัดการผู้ใช้งาน', current: current === 'users' },
    { href: 'exams.html', label: 'การสอบทั้งหมด', current: current === 'exams' },
    { href: '../proctor/', label: 'ติดตามการสอบวันนี้', current: false },
    { href: '../reports/', label: 'รายงานและวิเคราะห์ผล', current: false },
    { href: 'incidents.html', label: 'เหตุการณ์ / Incident', current: current === 'incidents' },
    { href: 'staff.html', label: 'เจ้าหน้าที่และ Audit', current: current === 'staff' },
    { href: '../author/', label: 'รายวิชาและข้อสอบ', current: false },
  ];
}
