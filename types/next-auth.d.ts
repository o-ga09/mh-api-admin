import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface User {
    googleEmailVerified?: boolean | null;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    googleEmailVerified?: boolean;
  }
}
