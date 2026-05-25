export type QuantityRow = {
  productCode: string;
  size?: string;
  color?: string;
  stock?: number;     // available
  reserved?: number;  // reserved elsewhere
  value: number;      // user-entered quantity
};

export type QuantityValidationResult = {
  isValid: boolean;
  total: number;
  errors: string[];
};
