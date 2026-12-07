// Admin navigation shared by admin pages (groups open/close in the sidebar).
export function adminNav(current) {
  return [
    { href: './', label: 'ภาพรวมระบบ', icon: 'home', current: current === 'home' },
    { id: 'exam', label: 'การสอบ', icon: 'clipboard', children: [
      { href: 'exams.html', label: 'การสอบทั้งหมด', current: current === 'exams' },
      { href: '../proctor/', label: 'ติดตามการสอบวันนี้' },
      { href: '../author/', label: 'จัดการรายวิชาและข้อสอบ' },
    ] },
    { id: 'report', label: 'รายงานและตรวจสอบ', icon: 'chart', children: [
      { href: '../reports/', label: 'รายงานและวิเคราะห์ผล' },
      { href: 'incidents.html', label: 'เหตุการณ์ / Incident', current: current === 'incidents' },
      { href: 'staff.html', label: 'เจ้าหน้าที่และ Audit', current: current === 'staff' },
    ] },
    { href: 'users.html', label: 'จัดการผู้ใช้งาน', icon: 'users', current: current === 'users' },
  ];
}
