/**
 * mock 的类型出口：**只 re-export shared 的 z.infer 结果，不新增字段**（02 §5.1 硬约束 1）。
 * 如果这里出现了 shared 之外的字段，说明 mock 正在"发明"契约，接后端时页面必然炸。
 */
export type * from '@aichar/shared/types'
export type * from '@aichar/shared/schema'
