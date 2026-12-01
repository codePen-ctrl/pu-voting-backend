import type { RowDataPacket } from "mysql2";

export type PrimitiveValue =
    | string
    | number
    | boolean
    | null
    | Date;

export type WhereOperator =
    | "$gt"
    | "$gte"
    | "$lt"
    | "$lte"
    | "$ne"
    | "$like"
    | "$in"
    | "$isNull";

export type WhereValue =
    | PrimitiveValue
    | {
          $gt?: PrimitiveValue;
          $gte?: PrimitiveValue;
          $lt?: PrimitiveValue;
          $lte?: PrimitiveValue;
          $ne?: PrimitiveValue;
          $like?: string;
          $in?: PrimitiveValue[];
          $isNull?: boolean;
      };

export type Where = Record<string, WhereValue>;

export type OrderDirection = "ASC" | "DESC";

export type OrderBy =
    | Record<string, OrderDirection>
    | Array<{
          column: string;
          direction?: OrderDirection;
      }>;

export interface GetTableOptions {
    table: string;

    columns?: string[];

    where?: Where;

    orderBy?: OrderBy;

    limit?: number;

    offset?: number;

    first?: boolean;

    lock?: "UPDATE";
}

export interface QueryResult<T extends RowDataPacket = RowDataPacket> {
    rows: T[];

    count: number;
}