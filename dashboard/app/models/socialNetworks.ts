type Model = {
  _id: string;
  name: string;
  logo: string;
  link: string;
  ordering: number;
  published: boolean;
  placement?: string;
};

export function validateSocialLogo(data: Record<string, unknown>) {
  if (!(data.logo instanceof File)) return;
  const allowedTypes = ["image/jpeg", "image/png", "image/gif", "image/webp", "image/svg+xml"];
  if (!allowedTypes.includes(data.logo.type) &&
      (data.logo.type || !/\.(jpe?g|png|gif|webp|svg)$/i.test(data.logo.name))) {
    throw new Error("El logo debe ser una imagen JPEG, PNG, GIF, WebP o SVG");
  }
}

export const Model = (data: any): Model => {
  const obj = {
    ordering: Number(data.ordering) || 0,
  } as Model;

  if (data._id) {
    obj._id = String(data._id);
  }

  if (data.name) {
    obj.name = String(data.name);
  }

  if (data.logo) {
    obj.logo = String(data.logo);
  }

  if (data.link) {
    obj.link = String(data.link);
  }

  if (data.published !== undefined) {
    obj.published = Boolean(data.published);
  }

  if (data.placement) {
    obj.placement = String(data.placement);
  }

  return obj;
};
