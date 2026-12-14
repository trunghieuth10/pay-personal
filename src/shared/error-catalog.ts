export interface ErrorPageInfo {
  status: number;
  title: string;
  subtitle: string;
  hint: string;
}

export const ERROR_CATALOG: Record<number, Omit<ErrorPageInfo, 'status'>> = {
  400: {
    title: 'Yêu cầu không hợp lệ',
    subtitle: 'Trình duyệt hoặc ứng dụng vừa gửi lên một yêu cầu không đúng định dạng.',
    hint: 'Kiểm tra lại đường dẫn hoặc dữ liệu đã nhập rồi thử lại.',
  },
  401: {
    title: 'Chưa xác thực truy cập',
    subtitle: 'Bạn cần đăng nhập hoặc cung cấp phiên hợp lệ để xem nội dung này.',
    hint: 'Quay về trang chủ để đăng nhập lại vào hệ thống.',
  },
  403: {
    title: 'Không có quyền truy cập',
    subtitle: 'Tài khoản hoặc liên kết hiện tại không được phép mở tài nguyên này.',
    hint: 'Liên hệ quản trị viên hoặc kiểm tra lại quyền truy cập của bạn.',
  },
  404: {
    title: 'Không tìm thấy trang',
    subtitle: 'Đường dẫn bạn truy cập không tồn tại, đã bị di chuyển hoặc đã hết hạn.',
    hint: 'Kiểm tra lại URL hoặc quay về trang tổng quan Pay Personal.',
  },
  405: {
    title: 'Phương thức không được hỗ trợ',
    subtitle: 'Máy chủ không cho phép sử dụng phương thức HTTP này tại địa chỉ hiện tại.',
    hint: 'Thử tải lại trang bằng GET hoặc quay về trang chủ.',
  },
  408: {
    title: 'Hết thời gian chờ phản hồi',
    subtitle: 'Kết nối tới máy chủ mất quá nhiều thời gian trước khi hoàn tất.',
    hint: 'Kiểm tra kết nối mạng và thử tải lại trang.',
  },
  429: {
    title: 'Quá nhiều yêu cầu',
    subtitle: 'Bạn vừa gửi quá nhiều yêu cầu trong một khoảng thời gian ngắn.',
    hint: 'Vui lòng chờ vài giây rồi thử lại.',
  },
  500: {
    title: 'Lỗi máy chủ nội bộ',
    subtitle: 'Hệ thống gặp sự cố ngoài ý muốn khi xử lý yêu cầu này.',
    hint: 'Thử tải lại trang sau giây lát hoặc báo lỗi cho quản trị viên.',
  },
  501: {
    title: 'Tính năng chưa được hỗ trợ',
    subtitle: 'Máy chủ chưa triển khai phương thức hoặc chức năng mà yêu cầu này đòi hỏi.',
    hint: 'Quay về trang chủ hoặc kiểm tra lại phương thức truy cập.',
  },
  502: {
    title: 'Lỗi cổng kết nối',
    subtitle: 'Máy chủ nhận được phản hồi không hợp lệ từ dịch vụ trung gian.',
    hint: 'Thử tải lại trang sau vài giây.',
  },
  503: {
    title: 'Dịch vụ tạm thời gián đoạn',
    subtitle: 'Hệ thống đang bảo trì hoặc quá tải tạm thời.',
    hint: 'Vui lòng thử lại sau ít phút.',
  },
  504: {
    title: 'Cổng kết nối quá thời gian',
    subtitle: 'Dịch vụ phía sau không phản hồi kịp thời.',
    hint: 'Thử tải lại trang sau vài giây.',
  },
};

export function resolveErrorPageInfo(status: number): ErrorPageInfo {
  const cleanStatus = Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
  const entry = ERROR_CATALOG[cleanStatus] ?? {
    title: cleanStatus >= 500 ? 'Lỗi hệ thống' : 'Yêu cầu không thể hoàn tất',
    subtitle: `Máy chủ đã trả về mã trạng thái HTTP ${cleanStatus}.`,
    hint: 'Bạn có thể thử tải lại trang hoặc quay về trang chủ.',
  };
  return { status: cleanStatus, ...entry };
}
