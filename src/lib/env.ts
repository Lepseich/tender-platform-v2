import "dotenv/config";

const getRequiredEnv = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};
export const DATABASE_URL = getRequiredEnv("DATABASE_URL");
export const JWT_SECRET = getRequiredEnv("JWT_SECRET");
if (JWT_SECRET.length < 32)
  throw new Error("JWT_SECRET must be at least 32 characters");
