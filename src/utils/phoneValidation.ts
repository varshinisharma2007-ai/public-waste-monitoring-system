/**
 * Phone Number Validation & Masking Utility
 * Supports Indian mobile numbers (+91 followed by 10 digits starting with 6, 7, 8, or 9)
 */

export interface PhoneValidationResult {
  isValid: boolean;
  formattedNumber: string; // E.164 standard e.g. +919876543210
  error?: string;
}

/**
 * Validates and standardizes an Indian mobile phone number.
 * Accepts formats like:
 * - 9876543210
 * - 09876543210
 * - +91 98765 43210
 * - +91-9876543210
 * - 919876543210
 */
export function validateIndianPhoneNumber(input: string): PhoneValidationResult {
  if (!input || typeof input !== 'string') {
    return {
      isValid: false,
      formattedNumber: '',
      error: 'Mobile number is required.',
    };
  }

  // Strip spaces, dashes, parentheses
  const cleaned = input.trim().replace(/[\s\-()]/g, '');

  // Extract 10-digit number
  let tenDigit = '';
  if (/^\+91[6-9]\d{9}$/.test(cleaned)) {
    tenDigit = cleaned.slice(3);
  } else if (/^91[6-9]\d{9}$/.test(cleaned)) {
    tenDigit = cleaned.slice(2);
  } else if (/^0[6-9]\d{9}$/.test(cleaned)) {
    tenDigit = cleaned.slice(1);
  } else if (/^[6-9]\d{9}$/.test(cleaned)) {
    tenDigit = cleaned;
  } else {
    return {
      isValid: false,
      formattedNumber: input,
      error: 'Please enter a valid 10-digit Indian mobile number (+91 followed by 10 digits starting with 6-9).',
    };
  }

  return {
    isValid: true,
    formattedNumber: `+91${tenDigit}`,
  };
}

/**
 * Masks mobile number for privacy (Requirement 7: mask most digits)
 * e.g. +919876543210 -> +91 98•••••210
 */
export function maskPhoneNumber(phone: string): string {
  if (!phone) return 'Not configured';
  const cleaned = phone.replace(/[\s\-]/g, '');
  if (cleaned.length >= 10) {
    const last3 = cleaned.slice(-3);
    const firstPart = cleaned.length > 10 ? cleaned.slice(0, cleaned.length - 8) : cleaned.slice(0, 2);
    return `${firstPart}•••••${last3}`;
  }
  return phone;
}
