import { Db, MongoClient, ObjectId } from "mongodb";
import type { NextRequest } from "next/server";
import { v4 as uuid } from "uuid";
import config from "@/app/config";
import { uploadSvc } from "@/app/services/api/upload";
import { ERRORS, FIELD_TYPES, HTTP_STATUS_CODES, SORT } from "@/app/constants";
import { FactorySvc } from "@/app/services/api/factory";
import { formDataToObject } from "@/app/utils";
import qs from "qs";

let _db: Db | null = null;
let _client: MongoClient | null = null;
let _connecting = false;

const MONGODB_URI =
  process.env.NODE_ENV === "development" && !process.env.DB_PROD
    ? (process.env.MONGODB_URI_DEV as string)
    : (process.env.MONGODB_URI as string);

async function connectWithRetry(retries = 5, delayMs = 5000): Promise<MongoClient> {
  let lastError: any;
  for (let i = 0; i < retries; i++) {
    try {
      const authClient =
        process.env.NODE_ENV === "development" && !process.env.DB_PROD
          ? undefined
          : {
              auth: {
                username: process.env.MONGODB_USER,
                password: process.env.MONGODB_PASSWORD,
              },
              authSource: process.env.MONGODB_AUTH_SOURCE,
            };
      const client = new MongoClient(MONGODB_URI, authClient);
      await client.connect();
      return client;
    } catch (error: any) {
      lastError = error;
      console.error(`MongoDB conexión fallida. Intento ${i + 1} de ${retries}:`, error.message);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

export const getDb = async (): Promise<Db> => {
  if (_db) {
    return _db;
  }
  if (_connecting) {
    while (_connecting) {
      await new Promise((r) => setTimeout(r, 100));
    }
    if (_db) return _db;
  }

  _connecting = true;
  try {
    _client = await connectWithRetry(5, 5000);
    _db = _client.db(process.env.MONGODB_DATABASE);
    return _db;
  } finally {
    _connecting = false;
  }
};

export const getCollection = async (collection: string) => {
  const db = await getDb();
  return db.collection(collection);
};

export const signData = (
  data: Record<string, any>,
  params?: Readonly<{
    id: boolean;
    timestamp: boolean;
  }>
) => {
  const signedData = { ...data };

  if (params?.id && !data.id) {
    signedData.id = uuid();
  }

  if (params?.timestamp) {
    if (!data.createdAt) {
      signedData.createdAt = new Date().toISOString();
    }
    signedData.updatedAt = new Date().toISOString();
  }

  return signedData;
};

export const toTimestamp = (date: Date) => Math.floor(date.getTime() / 1000);

export const getList = async ({
  req,
  collection,
  idx = "name",
  sort = SORT.ASC,
  queryObj = {},
  sortReplace = {},
  searchFields,
}: Readonly<{
  req: NextRequest;
  collection: string;
  idx?: string;
  sort?: number;
  queryObj?: Record<string, any>;
  sortReplace?: Record<string, any>;
  searchFields?: string[];
}>) => {
  try {
    const col = await getCollection(collection);
    const svc = FactorySvc(collection, col);
    const qp = req.nextUrl.searchParams;
    let sortField = qp.get("sort") || idx;
    const sortDir = Number(qp.get("sortDir")) || sort;

    if (sortReplace?.[sortField]) {
      sortField = sortReplace[sortField];
    }

    const limit = Number(qp.get("limit")) || config.table.limit;
    const skip = Number(qp.get("cursor")) || 0;

    if (!queryObj.$or) {
      const query = qp.get("query");

      if (query) {
        if (typeof JSON.parse(query) === "string") {
          queryObj.$or = (searchFields || [idx]).map((field) => ({
            [field]: { $regex: JSON.parse(query), $options: "i" },
          }));
        } else {
          const queryObjParsed = JSON.parse(query);
          queryObj.$or = queryObjParsed;
        }
      }
    }
    const searchParams = req.nextUrl.searchParams.toString();

    const params = qs.parse(searchParams, {
      ignoreQueryPrefix: true,
    });

    const filters = Object.keys(params.filters || {}).reduce(
      (acc: Record<string, any>, name: string) => {
        const modelizedValue = svc.modelize({
          [name]: (params.filters as Record<string, any>)[name],
        });
        acc[name] = modelizedValue[name];
        return acc;
      },
      {}
    );
    const customFilters: Record<string, any> =
      typeof params.filter === "object"
        ? Object.keys((params.filter as Record<string, any>) || {})
        : [];

    if (customFilters.length > 0) {
      customFilters.forEach((key: string) => {
        const filterValue = (params.filter as Record<string, any>)?.[key];
        filters[key] =
          key === "_id" && filterValue?.$in
            ? filterValue.$in.map((id: string) => new ObjectId(id))
            : filterValue;
      });
    }
    if (Object.keys(filters).length > 0) {
      if (!queryObj.$and) {
        queryObj.$and = [];
      }

      Object.keys(filters).forEach((key) => {
        if (Array.isArray(filters[key])) {
          queryObj.$and.push({ [key]: { $all: filters[key] } });
        } else {
          queryObj.$and.push({ [key]: filters[key] });
        }
      });
    }

    const total = await col.countDocuments(queryObj);

    const pages = Math.floor(total / Number(qp.get("limit"))) + 1;

    const sorts: Record<string, any> =
      sortField !== "_id"
        ? { [sortField]: sortDir === SORT.ASC ? 1 : -1, _id: 1 }
        : { _id: sortDir === SORT.ASC ? 1 : -1 };

    const items = await col
      .find(queryObj)
      .sort(sorts)
      .limit(limit)
      .skip(skip)
      .collation({ locale: "es", caseLevel: true })
      .toArray();

    const parsedItems = await Promise.all(items.map(async (item) => svc.parse(item)));

    const data = {
      timestamp: new Date().getTime(),
      total,
      items: parsedItems,
      pages,
      next: { limit, cursor: skip + limit },
      last: (pages - 1) * Number(limit) || 10,
    };
    return data;
  } catch (error) {
    console.log(error);
    return {};
  }
};

export const getItem = async ({
  query,
  collection,
}: Readonly<{
  query: object;
  collection: string;
}>) => {
  const col = await getCollection(collection);
  const svc = FactorySvc(collection, col);

  return svc.findOne(query);
};

export const postItem = async ({
  req,
  collection,
  types = {},
  options = {},
  modelize = false,
  validate,
}: Readonly<{
  req: NextRequest;
  collection: string;
  types?: Record<string, any>;
  options?: Record<string, any>;
  modelize?: boolean;
  validate?: (data: Record<string, unknown>) => void;
}>) => {
  const col = await getCollection(collection);
  const svc = FactorySvc(collection, col);

  const formData = await req.formData();
  const postObj: Record<string, any> = formDataToObject(formData, types, options);
  validate?.(postObj);

  const newObject = { ...(modelize ? svc.modelize(postObj) : postObj) };

  for (const key of Object.keys(types)) {
    const [value] = formData.getAll(key);
    if (value instanceof File) {
      if (options?.[key]?.path) {
        await uploadSvc.uploadS3(value, options[key].path as string);
      }
    }
  }

  return svc.create(newObject);
};

export const putItem = async ({
  id,
  req,
  collection,
  types = {},
  options = {},
  avoidUnset = false,
  modelize = false,
  validate,
  removeUploadedFiles = true,
}: Readonly<{
  id: string;
  req: NextRequest;
  collection: string;
  types?: Record<string, any>;
  options?: Record<string, any>;
  avoidUnset?: boolean;
  modelize?: boolean;
  validate?: (data: Record<string, unknown>) => void;
  removeUploadedFiles?: boolean;
}>) => {
  const col = await getCollection(collection);
  const svc = FactorySvc(collection, col);
  const item = await svc.getById(id);

  const formData = await req.formData();
  validate?.(formDataToObject(formData, types, options));

  for (const key of Object.keys(types)) {
    const [value] = formData.getAll(key);
    if (value instanceof File) {
      if (options?.[key]?.path) {
        await uploadSvc.uploadS3(value, options[key].path as string);
        formData.set(key, value.name);
      }
    }

    if (removeUploadedFiles && !value && [FIELD_TYPES.IMAGE_UPLOADER, FIELD_TYPES.VIDEO_UPLOADER].includes(types[key])) {
      if (options?.[key]?.path) {
        try {
          await uploadSvc.deleteS3(item[key]);
        } catch {}
        formData.delete(key);
      }
    }
  }

  const putObj: Record<string, any> = formDataToObject(formData, types, options);

  const updateObject = {
    ...(modelize ? svc.modelize(putObj) : putObj),
    _id: id,
  };

  return svc.update(updateObject, avoidUnset);
};

export const deleteItem = async ({
  id,
  req,
  collection,
  types = {},
  options = {},
}: Readonly<{
  id: string;
  req: NextRequest;
  collection: string;
  types?: Record<string, any>;
  options?: Record<string, any>;
}>) => {
  const col = await getCollection(collection);
  const svc = FactorySvc(collection, col);
  const item = await svc.getById(id);

  if (types && options) {
    Object.keys(types).forEach(async (key) => {
      if ([FIELD_TYPES.IMAGE_UPLOADER, FIELD_TYPES.VIDEO_UPLOADER].includes(types[key])) {
        if (options?.[key]?.path) {
          await uploadSvc.deleteS3(item[key]);
        }
      }
    });
  }

  return svc.remove(id);
};

export const batchPutItems = async ({
  req,
  collection,
  types = {},
  options = {},
  avoidUnset = false,
}: Readonly<{
  req: NextRequest;
  collection: string;
  types?: Record<string, any>;
  options?: Record<string, any>;
  avoidUnset?: boolean;
}>) => {
  const col = await getCollection(collection);
  const svc = FactorySvc(collection, col);

  const formData = await req.formData();

  const dataObj = formDataToObject(formData, { ...types, ids: FIELD_TYPES.MULTISELECT }, options);

  const ids = dataObj.ids.length > 0 ? dataObj.ids : [];

  const items = await Promise.all(
    ids.map(async (id: string) => {
      const el = await svc.findOne({ id });

      const updateFields = Object.keys(dataObj).reduce((acc: Record<string, any>, key: string) => {
        if (key in types) {
          if (el[key] instanceof Array) {
            const dataObjValues = dataObj[key].filter((value: any) => value) || [];
            if (dataObjValues.length === 0) return acc;
            acc[key] = [...new Set([...(el[key] || []), ...dataObjValues])];
          } else if (dataObj[key] !== el[key]) {
            acc[key] = dataObj[key];
          }
        }
        return acc;
      }, {});

      if (Object.keys(updateFields).length === 0) {
        return el;
      }

      return svc.update(
        {
          ...el,
          ...updateFields,
        },
        avoidUnset
      );
    })
  );

  return items;
};

const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(",") || [];

export const corsOptions = (req: NextRequest): any => {
  const origin = req.headers.get("origin") || "null";

  if (!origin || (origin !== "null" && !allowedOrigins.includes(origin))) {
    console.log("CORS error", origin, req);
    return [{ error: ERRORS.CORS }, { status: HTTP_STATUS_CODES.FORBIDDEN }];
  }

  return [
    {},
    {
      status: HTTP_STATUS_CODES.OK,
      headers: {
        "Access-Control-Allow-Origin": origin === "null" ? "*" : origin,
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      },
    },
  ];
};

export const getQueryFilter = (req: NextRequest, property: string, asArray: boolean = false) => {
  const searchParams = req.nextUrl.searchParams.toString();
  const params = qs.parse(searchParams, { ignoreQueryPrefix: true }) as any;
  if (params?.filters?.[property] instanceof Array && params?.filters?.[property].length) {
    if (params.filters[property].length > 1 || asArray) {
      return params.filters[property];
    } else {
      return params.filters[property][0];
    }
  }
};

export const removeQueryFilter = (req: NextRequest, property: string) => {
  const searchParams = req.nextUrl.searchParams.toString();
  const params = qs.parse(searchParams, { ignoreQueryPrefix: true }) as any;
  if (params?.filters?.[property]) {
    if (params.filters[property].length > 0) {
      params.filters[property].forEach((value: string, index: number) => {
        req.nextUrl.searchParams.delete(`filters[${property}][${String(index)}]`);
      });
    }
  }
};
