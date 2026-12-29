import { z } from "zod";
import { domesticBanks } from "./bank-options";
export const bankFields = z.object({
  bank_name: z.enum(domesticBanks),
  account_number: z
    .string()
    .trim()
    .regex(/^[0-9\- ]+$/)
    .transform((v) => v.replace(/[- ]/g, ""))
    .pipe(z.string().regex(/^[0-9]{8,20}$/)),
  account_holder: z.string().trim().min(1).max(80),
});
