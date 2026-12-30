"use server";
import { cookies } from "next/headers";
import { z } from "zod";
import { configured, createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { usernameField } from "@/lib/username";
import { resolveLoginEmail, loginDirectory } from "@/lib/supabase/login-directory";
import { bankFields } from "@/lib/bank-details";
const authEmailForUsername = (username: string) =>
  `${username}@viagra-iota.vercel.app`;
const signupFields = z.object({
  name: z.string().trim().min(1).max(80),
  phone: z.string().regex(/^[0-9+\- ]{9,20}$/),
});
const memberFields = signupFields.extend({
  postcode: z.string().trim().regex(/^(?:\d{5})?$/).default(""),
  address: z.string().trim().max(200).default(""),
  address_detail: z.string().trim().max(200).default(""),
});
const profileFields = z.object({
  email: z.email(),
  phone: z.string().regex(/^[0-9+\- ]{9,20}$/),
  password: z.union([z.string().min(6).max(128), z.literal("")]).default(""),
});
const addressFields = z.object({
  postcode: z.string().trim().regex(/^(?:\d{5})?$/).default(""),
  address: z.string().trim().max(200).default(""),
  address_detail: z.string().trim().max(200).default(""),
});
export async function signupCenters(): Promise<{ centers: { id: string; name: string }[]; error?: string }> {
  if (!configured()) return { centers: [] };
  try {
    const { data, error } = await loginDirectory().from("centers").select("id,name").is("deleted_at", null).order("name");
    if (error) throw error;
    return { centers: data ?? [] };
  } catch { return { centers: [], error: "센터 목록을 불러오지 못했습니다. 잠시 후 다시 시도하세요." }; }
}
export async function signupSponsorVacancies(username: string): Promise<{
  available?: { L: boolean; R: boolean };
  error?: string;
}> {
  const parsed = usernameField.safeParse(username);
  if (!parsed.success) return { error: "후원인 아이디를 확인하세요." };
  try {
    const directory = loginDirectory();
    const { data: sponsor, error: sponsorError } = await directory
      .from("members")
      .select("id")
      .eq("username", parsed.data)
      .eq("role", "member")
      .eq("status", "active")
      .maybeSingle();
    if (sponsorError) throw sponsorError;
    if (!sponsor) return { error: "활동 중인 후원인 아이디를 확인하세요." };
    const { data: occupied, error: seatsError } = await directory
      .from("members")
      .select("position")
      .eq("sponsor_id", sponsor.id);
    if (seatsError) throw seatsError;
    return {
      available: {
        L: !occupied?.some((member) => member.position === "L"),
        R: !occupied?.some((member) => member.position === "R"),
      },
    };
  } catch {
    return { error: "후원 빈자리를 확인하지 못했습니다. 다시 시도하세요." };
  }
}
export async function authenticate(form: FormData) {
  if (!configured())
    return {
      error: "Supabase 연결 후 회원가입과 로그인을 사용할 수 있습니다.",
    };
  const client = await createClient();
  const password = z.string().min(6).max(128).safeParse(form.get("password"));
  if (!password.success) return { error: "비밀번호는 6자 이상 입력하세요." };
  if (form.get("mode") === "signup") {
    const email = z.email().safeParse(String(form.get("email") ?? "").trim());
    const username = usernameField.safeParse(form.get("username"));
    if (!email.success) return { error: "이메일 주소를 확인하세요." };
    if (!username.success) return { error: "아이디는 영문으로 시작하는 4~20자의 영문·숫자·밑줄로 입력하세요." };
    if (form.get("portal") === "admin")
      return {
        error: "관리자 계정은 기존 회원에게 권한을 지정하여 생성합니다.",
      };
    const profile = signupFields.safeParse(Object.fromEntries(form));
    const rawBank = {
      bank_name: String(form.get("bank_name") ?? "").trim(),
      account_number: String(form.get("account_number") ?? "").trim(),
      account_holder: String(form.get("account_holder") ?? "").trim(),
    };
    const hasBank = Object.values(rawBank).some(Boolean);
    const bank = hasBank ? bankFields.safeParse(rawBank) : null;
    if (bank && !bank.success)
      return {
        error: "계좌를 등록하려면 은행, 계좌번호, 예금주를 모두 확인하세요.",
      };
    if (!profile.success)
      return {
        error: "이름과 연락처를 확인하세요.",
      };
    try {
      if (await resolveLoginEmail(username.data)) return { error: "이미 사용 중인 아이디입니다." };
    } catch { return { error: "아이디 확인 중 오류가 발생했습니다. 잠시 후 다시 시도하세요." }; }
    const placement = z.object({
      referrer_username: z.union([usernameField, z.literal("")]),
      sponsor_username: z.union([usernameField, z.literal("")]),
      sponsor_position: z.enum(["", "L", "R"]),
      signup_center_id: z.union([z.uuid(), z.literal("")]),
    }).safeParse({
      referrer_username: String(form.get("referrer_username") ?? "").trim(),
      sponsor_username: String(form.get("sponsor_username") ?? "").trim(),
      sponsor_position: String(form.get("sponsor_position") ?? ""),
      signup_center_id: String(form.get("signup_center_id") ?? ""),
    });
    if (!placement.success) return { error: "추천인·후원인 아이디와 센터 선택을 확인하세요." };
    try {
      const { error } = await loginDirectory().rpc("validate_signup_placement", {
        p_referrer: placement.data.referrer_username, p_sponsor: placement.data.sponsor_username,
        p_position: placement.data.sponsor_position, p_center: placement.data.signup_center_id || null,
      });
      if (error) return { error: error.code === "P0001" ? error.message : "추천·후원 배치를 확인하지 못했습니다. 다시 시도하세요." };
    } catch { return { error: "가입 정보를 확인하지 못했습니다. 잠시 후 다시 시도하세요." }; }
    const { error } = await loginDirectory().auth.admin.createUser({
      email: authEmailForUsername(username.data),
      password: password.data,
      email_confirm: true,
      user_metadata: {
        ...profile.data,
        ...placement.data,
        username: username.data,
        signup_email: email.data,
        ...(bank?.success ? bank.data : {}),
      },
    });
    if (error)
      return {
        error:
          error.code === "email_exists" || error.message.includes("already")
            ? "이미 사용 중인 아이디입니다."
            : "가입하지 못했습니다. 아이디 중복, 추천인·센터 및 입력 정보를 확인한 뒤 다시 시도하세요.",
      };
    return {
      message:
        "가입이 완료되었습니다. 아이디와 비밀번호로 바로 로그인하세요. 추천인·센터 정보가 저장되었습니다. " +
        (placement.data.sponsor_username
          ? "선택한 후원 자리에도 배치되었습니다."
          : "후원 배치는 가입 후 추천인이 조직도에서 지정할 수 있습니다."),
    };
  }
  const identifier = String(form.get("identifier") ?? form.get("email") ?? "").trim();
  let email = identifier;
  if (!identifier.includes("@")) {
    const username = usernameField.safeParse(identifier);
    if (!username.success) return { error: "아이디 또는 비밀번호를 확인하세요." };
    try {
      const resolved = await resolveLoginEmail(username.data);
      if (!resolved) return { error: "아이디 또는 비밀번호를 확인하세요." };
      email = resolved;
    }
    catch { return { error: "로그인 연결을 확인하지 못했습니다. 잠시 후 다시 시도하세요." }; }
  }
  if (!z.email().safeParse(email).success) return { error: "아이디 또는 비밀번호를 확인하세요." };
  const { data, error } = await client.auth.signInWithPassword({ email, password: password.data });
  if (error) return { error: "아이디 또는 비밀번호를 확인하세요." };
  const { data: profile, error: profileError } = await client
    .from("members")
    .select("role,status")
    .eq("id", data.user.id)
    .single();
  if (profileError || !profile)
    return { error: "계정 정보를 확인하지 못했습니다. 다시 시도하세요." };
  if (form.get("portal") === "admin") {
    if (profile?.role !== "admin" || profile.status !== "active") {
      await client.auth.signOut();
      return { error: "관리자 권한이 있는 계정으로 로그인하세요." };
    }
    redirect("/admin");
  }
  if (profile.role === "admin")
    return {
      error:
        "회원 전용 로그인입니다. 회원 계정으로 로그인해 주세요. 관리자 계정은 /admin에서 이용할 수 있습니다.",
    };
  redirect("/app");
}
export async function logout(portal: "admin" | "member" = "member") {
  if (configured()) {
    const client = await createClient();
    const jar = await cookies();
    const device = jar.get("vp-push-device")?.value;
    if (device) await client.rpc("unsubscribe_push", { p_id: device });
    jar.delete("vp-push-device");
    await client.auth.signOut();
  }
  redirect(portal === "admin" ? "/admin/login" : "/login");
}
async function adminClient() {
  if (!configured()) throw new Error("Supabase 연결이 필요합니다.");
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) throw new Error("로그인이 필요합니다.");
  const { data } = await client
    .from("members")
    .select("role,status")
    .eq("id", user.id)
    .single();
  if (data?.role !== "admin" || data.status !== "active")
    throw new Error("관리자 권한이 필요합니다.");
  return client;
}
export async function mutate(
  action: string,
  payload: Record<string, unknown>,
): Promise<{ error?: string }> {
  try {
    const client = await adminClient();
    let rpc: string;
    let args: Record<string, unknown>;
    const uuid = z.uuid();
    if (action === "credit") {
      const p = z
        .object({
          member: uuid,
          request: uuid,
          note: z.string().trim().min(1).max(500),
          tier: z.union([z.literal(500000), z.literal(1000000), z.literal(2000000), z.literal(3000000), z.literal(5000000)]).optional(),
        })
        .parse(payload);
      rpc = p.tier ? "credit_tier" : "credit_purchase";
      args = { p_member: p.member, p_request: p.request, p_note: p.note };
      if (p.tier) args.p_pv = p.tier;
    } else if (action === "bonus-cap-credit") {
      const p = z.object({
        member: uuid,
        request: uuid,
        amount: z.number().int().min(1).max(1000000000000),
        note: z.string().trim().min(1).max(500),
      }).parse(payload);
      rpc = "credit_bonus_cap";
      args = { p_member: p.member, p_request: p.request, p_amount: p.amount, p_note: p.note };
    } else if (action === "shipping") {
      const p = z
        .object({
          purchase: uuid,
          status: z.enum(["pending", "delivered"]),
          tracking: z.string().max(100),
        })
        .parse(payload);
      rpc = "update_shipping";
      args = {
        p_purchase: p.purchase,
        p_status: p.status,
        p_tracking: p.tracking,
      };
    } else if (action === "member") {
      const p = memberFields
        .extend({
          id: uuid,
          status: z.enum(["active", "suspended"]),
          referrer_id: uuid.nullable(),
          sponsor_id: uuid.nullable(),
          position: z.enum(["L", "R"]).nullable(),
          center_id: uuid.nullable(),
          lucky_bag_count: z.number().int().min(0).max(1000000000),
          treasure_box_count: z.number().int().min(0).max(1000000000),
          password: z.union([z.string().min(6).max(128), z.literal("")]).optional(),
        })
        .parse(payload);
      rpc = "update_member_with_collectibles";
      const rawBank = {
        bank_name: payload.bank_name ?? "",
        account_number: payload.account_number ?? "",
        account_holder: payload.account_holder ?? "",
      };
      const bank = Object.values(rawBank).every((v) => v === "")
        ? null
        : bankFields.parse(rawBank);
      args = {
        p_member: p.id,
        p_name: p.name,
        p_phone: p.phone,
        p_postcode: p.postcode,
        p_address: p.address,
        p_detail: p.address_detail,
        p_bank: bank?.bank_name ?? null,
        p_account: bank?.account_number ?? null,
        p_holder: bank?.account_holder ?? null,
        p_status: p.status,
        p_referrer: p.referrer_id,
        p_sponsor: p.sponsor_id,
        p_position: p.position,
        p_center: p.center_id,
        p_lucky_bags: p.lucky_bag_count,
        p_treasure_boxes: p.treasure_box_count,
      };
    } else if (action === "update-center") {
      const p = z.object({ id: uuid, name: z.string().trim().min(1).max(80), owner: uuid }).parse(payload);
      rpc = "update_center";
      args = { p_id: p.id, p_name: p.name, p_owner: p.owner };
    } else if (action === "center") {
      const p = z
        .object({ name: z.string().trim().min(1).max(80), owner: uuid })
        .parse(payload);
      rpc = "create_center";
      args = { p_name: p.name, p_owner: p.owner };
    } else if (action === "delete-center") {
      const p = z.object({ id: uuid }).parse(payload);
      rpc = "delete_center";
      args = { p_id: p.id };
    } else if (action === "withdrawal") {
      const p = z.object({ id: uuid, status: z.enum(["approved", "rejected"]), note: z.string().max(500).default("") }).parse(payload);
      rpc = "process_withdrawal";
      args = { p_id: p.id, p_status: p.status, p_note: p.note };
    } else if (action === "deposit") {
      const p = z.object({ id: uuid, status: z.enum(["approved", "rejected"]), note: z.string().max(500).default("") }).parse(payload);
      rpc = "process_deposit";
      args = { p_id: p.id, p_status: p.status, p_note: p.note };
    } else if (action === "close") {
      const p = z
        .object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
        .parse(payload);
      rpc = "close_day";
      args = { p_day: p.day };
    } else return { error: "지원하지 않는 작업입니다." };
    const { error } = await client.rpc(rpc, args);
    if (error)
      return {
        error:
          error.code === "23505"
            ? "이미 사용 중인 후원 자리 또는 이름입니다."
            : error.message,
      };
    if (action === "member") {
      const nextPassword = typeof payload.password === "string" ? payload.password : "";
      if (nextPassword) {
        const id = String(payload.id ?? "");
        const { error: passwordError } = await loginDirectory().auth.admin.updateUserById(id, { password: nextPassword });
        if (passwordError) return { error: "회원 정보는 저장됐지만 비밀번호 변경에 실패했습니다." };
      }
    }
    revalidatePath("/admin");
    revalidatePath("/app", "layout");
    return {};
  } catch (error) {
    return {
      error:
        error instanceof z.ZodError
          ? "입력값을 확인하세요."
          : error instanceof Error
            ? error.message
            : "처리에 실패했습니다.",
    };
  }
}

export async function buyProduct(
  product: string,
  request: string,
): Promise<{ error?: string }> {
  const parsed = z
    .object({ product: z.uuid(), request: z.uuid() })
    .safeParse({ product, request });
  if (!parsed.success) return { error: "상품 정보를 확인하세요." };
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  const { data: priorPurchase, error: priorError } = await client
    .from("purchases")
    .select("id")
    .eq("id", request)
    .maybeSingle();
  if (priorError) return { error: "주문 상태를 확인하지 못했습니다. 다시 시도하세요." };
  if (!priorPurchase) {
    const { data: member, error: memberError } = await client
      .from("members")
      .select("postcode,address")
      .eq("id", user.id)
      .single();
    if (memberError || !member) return { error: "회원 정보를 확인하지 못했습니다." };
    if (!/^\d{5}$/.test(member.postcode) || !member.address.trim())
      return { error: "내 정보에서 배송지를 등록한 뒤 구매해 주세요." };
  }
  const { error } = await client.rpc("buy_product", {
    p_product: product,
    p_request: request,
  });
  if (error) return { error: error.message };
  revalidatePath("/app", "layout");
  revalidatePath("/admin");
  return {};
}
export async function loadOrganization(
  mode: "referral" | "sponsor",
  root: string | null,
  offset = 0,
) {
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  if (
    !["referral", "sponsor"].includes(mode) ||
    (root && !z.uuid().safeParse(root).success) ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    return { error: "조회 조건을 확인하세요." };
  const { data, error } = await client.rpc("my_organization", {
    p_mode: mode,
    p_root: root,
    p_offset: offset,
  });
  return error ? { error: error.message } : { data };
}

export async function loadOrganizationPage(
  mode: "referral" | "sponsor",
  root: string | null,
  depth = 3,
) {
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  if (
    !["referral", "sponsor"].includes(mode) ||
    (root && !z.uuid().safeParse(root).success) ||
    ![0, 3, 5, 10, 15, 20].includes(depth)
  )
    return { error: "조회 조건을 확인하세요." };
  const [tree, waiting] = await Promise.all([
    client.rpc("my_organization_tree", {
      p_mode: mode,
      p_root: root,
      p_depth: depth,
    }),
    client.rpc("my_unplaced_members"),
  ]);
  if (tree.error || waiting.error)
    return { error: tree.error?.message ?? waiting.error?.message };
  return { data: tree.data, pending: waiting.data };
}

export async function saveMyProfile(form: FormData): Promise<{ error?: string }> {
  const parsed = profileFields.safeParse({
    email: String(form.get("email") ?? "").trim(),
    phone: String(form.get("phone") ?? ""),
    password: String(form.get("password") ?? ""),
  });
  if (!parsed.success) return { error: "이메일, 전화번호, 비밀번호를 확인하세요." };
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  if (parsed.data.password) {
    const { error } = await client.auth.updateUser({ password: parsed.data.password });
    if (error) return { error: "비밀번호를 변경하지 못했습니다." };
  }
  const { error } = await client.rpc("update_my_profile", { p_email: parsed.data.email, p_phone: parsed.data.phone });
  if (error) return { error: error.message };
  revalidatePath("/app", "layout");
  revalidatePath("/admin");
  return {};
}

export async function saveMyAddress(form: FormData): Promise<{ error?: string }> {
  const parsed = addressFields.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "배송지 정보를 확인하세요." };
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  const { error } = await client.rpc("update_my_address", { p_postcode: parsed.data.postcode, p_address: parsed.data.address, p_detail: parsed.data.address_detail });
  if (error) return { error: error.message };
  revalidatePath("/app", "layout");
  revalidatePath("/admin");
  return {};
}

export async function requestMyWithdrawal(form: FormData): Promise<{ error?: string }> {
  const parsed = z.object({ amount: z.coerce.number().int().positive(), note: z.string().trim().max(500).default("") }).safeParse({
    amount: form.get("amount"),
    note: String(form.get("note") ?? ""),
  });
  if (!parsed.success) return { error: "출금 금액을 확인하세요." };
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  const { error } = await client.rpc("request_withdrawal", { p_amount: parsed.data.amount, p_note: parsed.data.note });
  if (error) return { error: error.message };
  revalidatePath("/app", "layout");
  revalidatePath("/admin");
  return {};
}

export async function requestMyDeposit(form: FormData): Promise<{ error?: string }> {
  const parsed = z.object({
    depositorName: z.string().trim().min(1).max(80),
    cash: z.coerce.number().int().refine((value) =>
      [550000, 1100000, 2200000, 3300000, 5500000].includes(value)),
  }).safeParse({
    depositorName: String(form.get("depositorName") ?? ""),
    cash: form.get("cash"),
  });
  if (!parsed.success) return { error: "입금자명과 신청 가능한 입금액을 확인하세요." };
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  const { error } = await client.rpc("request_deposit", {
    p_depositor_name: parsed.data.depositorName,
    p_cash: parsed.data.cash,
  });
  if (error) return { error: error.code === "23505" ? "같은 입금자명과 금액의 승인대기 신청이 이미 있습니다." : error.message };
  revalidatePath("/app", "layout");
  revalidatePath("/admin");
  return {};
}

export async function findTransferRecipient(username: string): Promise<{
  recipient?: { username: string; name: string; member_code: string };
  error?: string;
}> {
  const parsed = z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{3,19}$/).safeParse(username);
  if (!parsed.success) return { error: "받는 사람의 로그인 아이디를 확인하세요." };
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  const { data, error } = await client.rpc("find_transfer_recipient", { p_username: parsed.data });
  if (error) return { error: error.message };
  if (!data) return { error: "받는 사람을 찾을 수 없습니다. 아이디를 확인하세요." };
  return { recipient: data as { username: string; name: string; member_code: string } };
}

export async function sendMyTransfer(form: FormData): Promise<{ error?: string }> {
  const parsed = z.object({
    request: z.uuid(),
    recipientUsername: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{3,19}$/),
    asset: z.enum(["bonus", "pv", "lucky_bag", "treasure_box"]),
    amount: z.coerce.number().int().positive().safe(),
  }).safeParse({
    request: form.get("request"),
    recipientUsername: form.get("recipientUsername"),
    asset: form.get("asset"),
    amount: form.get("amount"),
  });
  if (!parsed.success) return { error: "받는 사람, 전송 종류와 수량을 확인하세요." };
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  const { error } = await client.rpc("transfer_member_asset", {
    p_request: parsed.data.request,
    p_recipient_username: parsed.data.recipientUsername,
    p_asset: parsed.data.asset,
    p_amount: parsed.data.amount,
  });
  if (error) return { error: error.message };
  revalidatePath("/app", "layout");
  revalidatePath("/admin");
  return {};
}

export async function swapMyAssets(form: FormData): Promise<{ error?: string }> {
  const parsed = z.object({
    request: z.uuid(),
    direction: z.enum(["bonus_to_pv", "pv_to_bonus"]),
    amount: z.coerce.number().int().positive().safe(),
  }).safeParse({
    request: form.get("request"),
    direction: form.get("direction"),
    amount: form.get("amount"),
  });
  if (!parsed.success) return { error: "전환 방향과 금액을 확인하세요." };
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  const { error } = await client.rpc("swap_member_assets", {
    p_request: parsed.data.request,
    p_direction: parsed.data.direction,
    p_amount: parsed.data.amount,
  });
  if (error) return { error: error.message };
  revalidatePath("/app", "layout");
  revalidatePath("/admin");
  return {};
}

export async function saveMyBank(form: FormData): Promise<{ error?: string }> {
  const bank = bankFields.safeParse(Object.fromEntries(form));
  if (!bank.success)
    return { error: "은행, 계좌번호(숫자 8~20자리), 예금주를 확인하세요." };
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  const { error } = await client.rpc("update_my_bank", {
    p_bank: bank.data.bank_name,
    p_account: bank.data.account_number,
    p_holder: bank.data.account_holder,
  });
  if (error) return { error: error.message };
  revalidatePath("/app", "layout");
  revalidatePath("/admin");
  return {};
}

export async function placeReferredMember(member: string, sponsor: string, position: string) {
 if (!z.uuid().safeParse(member).success || !z.uuid().safeParse(sponsor).success || !["L","R"].includes(position)) return { error: "회원과 좌우 자리를 확인하세요." };
 const client = await createClient();
 const { error } = await client.rpc("place_my_member", { p_member: member, p_sponsor: sponsor, p_position: position });
 if (error) return { error: error.message };
 revalidatePath("/app", "layout"); revalidatePath("/admin"); return {};
}
