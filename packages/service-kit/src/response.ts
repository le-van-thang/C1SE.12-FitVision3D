import type { Response, Request, NextFunction } from 'express';
import { ZodError } from 'zod';
import { ErrorCode, type ErrorCodeType, type ApiEnvelope } from '@fitvision3d/shared-contracts';

export { ErrorCode, type ErrorCodeType, type ApiEnvelope };

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCodeType;
  public readonly details?: Array<{ field: string; issue: string }>;

  constructor(
    statusCode: number,
    code: ErrorCodeType,
    message: string,
    details?: Array<{ field: string; issue: string }>
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Error.captureStackTrace(this, this.constructor);
  }
}

export function sendSuccess<T>(res: Response, data: T, statusCode = 200): Response {
  const envelope: ApiEnvelope<T> = {
    success: true,
    data,
    error: null,
    timestamp: new Date().toISOString(),
  };
  return res.status(statusCode).json(envelope);
}

export function sendError(
  res: Response,
  statusCode: number,
  code: ErrorCodeType | string,
  message: string,
  details?: Array<{ field: string; issue: string }>
): Response {
  const envelope: ApiEnvelope<null> = {
    success: false,
    data: null,
    error: {
      code,
      message,
      ...(details && details.length > 0 ? { details } : {}),
    },
    timestamp: new Date().toISOString(),
  };
  return res.status(statusCode).json(envelope);
}

function translateBackendMessage(msg: string, isEn: boolean): string {
  if (!isEn || !msg) return msg;

  if (msg.includes('nhập email') || msg.includes('nhập địa chỉ email') || msg.includes('email.')) {
    return 'Please enter your email address.';
  }
  if (msg.includes('nhập mật khẩu') || msg.includes('Mật khẩu không được để trống')) {
    return 'Please enter your password.';
  }
  if (msg.includes('nhập họ và tên') || msg.includes('Họ và tên')) {
    return 'Please enter your full name.';
  }
  if (msg.includes('không chính xác')) {
    return 'Incorrect email or password.';
  }
  if (msg.includes('chưa được kích hoạt')) {
    return 'Account email has not been activated. Please verify with OTP code.';
  }
  if (msg.includes('đã được sử dụng') || msg.includes('đã được đăng ký')) {
    return 'This email address is already in use by another account.';
  }
  if (msg.includes('tạm thời không được chấp nhận') || msg.includes('tên miền email')) {
    return 'Temporary/disposable email domains are not allowed.';
  }
  if (msg.includes('bị tạm khóa') || msg.includes('bị khóa')) {
    return 'Account is temporarily locked due to multiple failed attempts.';
  }
  if (msg.includes('bị tạm ngưng')) {
    return 'This account has been suspended.';
  }
  if (msg.includes('không chính xác hoặc đã hết hạn') || msg.includes('Mã OTP')) {
    return 'Invalid or expired OTP code.';
  }
  if (msg.includes('không trùng khớp') || msg.includes('không khớp')) {
    return 'Password confirmation does not match.';
  }
  if (msg.includes('Quá nhiều yêu cầu') || msg.includes('Quá số lần') || msg.includes('quá nhiều lần')) {
    return 'Too many attempts. Please try again after 1-2 minutes.';
  }
  if (msg.includes('Dữ liệu gửi lên không hợp lệ')) {
    return 'Invalid input data. Please check your fields.';
  }
  if (msg.includes('lỗi nội bộ') || msg.includes('lỗi hệ thống')) {
    return 'Internal server error. Please try again later.';
  }

  return msg;
}

export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction): void {
  const isEn = (req.headers['accept-language'] || '').toLowerCase().startsWith('en');

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      field: issue.path.join('.'),
      issue: translateBackendMessage(issue.message, isEn),
    }));
    const primaryMsg = details[0]?.issue || (isEn ? 'Invalid input data.' : 'Dữ liệu gửi lên không hợp lệ.');
    sendError(res, 400, ErrorCode.VALIDATION_FAILED, primaryMsg, details);
    return;
  }

  if (err instanceof AppError) {
    sendError(res, err.statusCode, err.code, translateBackendMessage(err.message, isEn), err.details);
    return;
  }

  console.error('[Unhandled Internal Error]:', err);
  sendError(
    res,
    500,
    ErrorCode.INTERNAL_SERVER_ERROR,
    isEn ? 'Internal server error. Please try again later.' : 'Đã xảy ra lỗi nội bộ hệ thống. Vui lòng thử lại sau.'
  );
}

