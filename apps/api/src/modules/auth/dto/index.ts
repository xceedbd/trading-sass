/** Auth request schemas live in @app/shared so the web app validates with the same rules. */
export {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '@app/shared';
