import { z } from "zod";
import { db } from "../../../../prisma/db";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { JWT_SECRET } from "../../../../lib/env";
import { SignJWT } from "jose";
import { emailSchema } from "../../../../lib/schemas";
const DUMMY_HASH = bcrypt.hashSync("BashdhjjafwaA", 12);
const secret = new TextEncoder().encode(JWT_SECRET);
const UserBody = z.object({
  email: emailSchema,
  password: z.string().min(1).max(72),
});

async function verifyUserPassword(
  inputPassword: string,
  userFromDb: { passwordHash: string } | null,
) {
  const targetHash = userFromDb ? userFromDb.passwordHash : DUMMY_HASH;
  const isPasswordValid = await bcrypt.compare(inputPassword, targetHash);
  return Boolean(userFromDb) && isPasswordValid;
}
export async function POST(request: Request) {
  let data: unknown;
  try {
    data = await request.json();
  } catch (error) {
    console.error("login failed", error);
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = UserBody.safeParse(data);
  if (!parsed.success) {
    console.log("Error of validation");
    return Response.json({ error: "Validation failed" }, { status: 400 });
  }
  const { email, password } = parsed.data;
  let user;
  let checkPassword;
  try {
    user = await db.orm.public.User.first({ email: email });
  } catch (error) {
    console.error("login: db query failed", error);
    return Response.json({ error: "Internal error" }, { status: 500 });
  }
  const activeUser = user && !user.deletedAt ? user : null;
  try {
    checkPassword = await verifyUserPassword(password, activeUser);
    if (!activeUser || !checkPassword) {
      return Response.json({ error: "Invalid credentials" }, { status: 401 });
    }
    const token = await new SignJWT({ role: activeUser.role })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(String(activeUser.id))
      .setIssuedAt()
      .setExpirationTime("24h")
      .sign(secret);
    const cookieStore = await cookies();
    cookieStore.set("token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 86400,
      path: "/",
    });
    return Response.json(
      { id: activeUser.id, email: activeUser.email, role: activeUser.role },
      { status: 200 },
    );
  } catch (error) {
    console.error("Login error:", error);
    return Response.json({ error: "Internal error" }, { status: 500 });
  }
}
