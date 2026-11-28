import "server-only";
import { NextResponse } from "next/server";
import { AppError, httpStatus } from "@/server/errors";

/** Wraps a route handler: maps AppError to JSON with the right status; hides internal errors. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof AppError) {
        return NextResponse.json(
          { error: err.message, code: err.code, fields: err.details },
          { status: httpStatus(err) },
        );
      }
      console.error(err);
      return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
    }
  };
}
