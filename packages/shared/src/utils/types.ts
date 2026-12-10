import type { Simplify, ValueOf } from "type-fest";

/** 使访问只读 Record 成员时对字符串 Key 更宽容（未知键返回 undefined） */
export type AllowAnyStringKey<RecordType extends Readonly<Record<string, unknown>>> = Simplify<
  Readonly<
    Record<keyof RecordType, ValueOf<RecordType>> & Record<string, ValueOf<RecordType> | undefined>
  >
>;