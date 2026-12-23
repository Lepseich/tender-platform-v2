import { z } from "zod";
import bcrypt from "bcryptjs";
import { db } from "../../../../prisma/db";
import { emailSchema } from "../../../../lib/schemas";
function isUniqueViolation(error: unknown): error is { sqlState: string } {
  return (
    typeof error === "object" &&
    error !== null &&
    "sqlState" in error &&
    typeof error.sqlState === "string" &&
    error.sqlState === "23505"
  );
}
const UserBody = z.object({
  email: emailSchema,
  username: z.string().optional(),
  password: z.string().min(8, "8 or more characters required").max(72),
  role: z.enum(["USER", "COMPANY", "MODERATOR", "ADMIN"]),
});

export async function POST(request: Request) {
  let data: unknown;
  try {
    data = await request.json();
  } catch (error) {
    console.error("register failed", error);
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = UserBody.safeParse(data);
  if (!parsed.success) {
    console.log("Error of validation", parsed.error.issues);
    return Response.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const { email, password, role, username } = parsed.data;
  if (role !== "USER" && role !== "COMPANY") {
    return Response.json({ error: "Role not allowed" }, { status: 403 });
  }
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    const user = await db.orm.public.User.create({
      email,
      passwordHash,
      role,
      username,
    });
    return Response.json(
      { id: user.id, email: user.email, role: user.role },
      { status: 201 },
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      return Response.json({ error: "Email already in use" }, { status: 409 });
    }
    console.error(error);
    return Response.json({ error: "Internal error" }, { status: 500 });
  }
}
