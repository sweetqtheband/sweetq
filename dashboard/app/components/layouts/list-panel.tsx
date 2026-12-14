"use client";

import { Panel } from "@/app/components";
import React, { useEffect, useMemo, useState, useCallback, Fragment, useRef } from "react";
import { Accordion, AccordionItem, Button, Form, Heading, Section, Stack } from "@carbon/react";
import { renderField } from "@/app/render";
import {
  EMPTY_ARRAY,
  EMPTY_OBJECT,
  FIELD_TYPES,
  NOOP,
  NOOP_ACTION,
  NOOP_ASYNC,
  NOOP_CLOSE,
} from "@/app/constants";
import { s3File, uuid } from "@/app/utils";
import { t } from "@/app/utils";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

interface ListPanelProps {
  id: string;
  ids?: string[] | null;
  items?: any[];
  data: any;
  onSave?: (data: any, files: any, ids: string[] | null) => Promise<boolean>;
  onClose?: (item: any) => Promise<void>;
  onAction?: Function;
  actionLabel?: string;
  publishNowLabel?: string;
  actionIcon?: string | null;
  checkAction?: Function | null;
  translations?: Record<string, any>;
  fields?: Record<string, any>;
  multiFields?: Record<string, any>;
  methods?: Record<string, any>;
  renders?: Record<string, any>;
  open?: string | null;
  setOpen?: Function;
  CONSTANTS?: any;
}

function ListPanel({
  id = "",
  ids = EMPTY_ARRAY,
  items = EMPTY_ARRAY,
  data = null,
  onSave = NOOP_ASYNC,
  onClose = NOOP_CLOSE,
  onAction = NOOP_ACTION,
  actionLabel = "",
  publishNowLabel = "",
  actionIcon = null,
  checkAction = null,
  translations = EMPTY_OBJECT,
  fields = EMPTY_OBJECT,
  multiFields = EMPTY_OBJECT,
  methods = EMPTY_OBJECT,
  renders = EMPTY_OBJECT,
  open = "",
  setOpen = NOOP,
  CONSTANTS = EMPTY_OBJECT,
}: Readonly<ListPanelProps>) {
  const { ACTIONS } = CONSTANTS;
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const { replace } = useRouter();
  const params = useMemo(() => new URLSearchParams(searchParams), [searchParams]);

  const action = actionIcon && typeof checkAction === "function" && checkAction(data)
    ? actionIcon
    : null;

  // Memoize computed default values
  const defaultIsInitialized = useMemo(
    () =>
      Object.keys(fields.types).reduce((acc: Record<string, boolean>, field: string) => {
        acc[field] = false;
        return acc;
      }, {}),
    [fields.types]
  );

  const [isInitialized, setIsInitialized] = useState<Record<string, boolean>>(defaultIsInitialized);

  const defaultSetFiles = useMemo(
    () =>
      Object.keys(fields.types).reduce((acc: Record<string, any[]>, field: string) => {
        if (
          [FIELD_TYPES.VIDEO_UPLOADER, FIELD_TYPES.IMAGE_UPLOADER, FIELD_TYPES.DOCUMENT_UPLOADER].includes(fields.types[field])
        ) {
          acc[field] = [];
        }
        return acc;
      }, {}),
    [fields.types]
  );

  const [formState, setFormState] = useState(data !== ACTIONS?.ADD ? { ...data } : {});

  const [internalState, setInternalState] = useState({});

  // Memoize initial search state
  const initialSearchState = useMemo(
    () => ({
      ...(fields?.search
        ? Object.keys(fields?.search).reduce((acc: Record<string, any>, field: string) => {
            acc[field] = false;
            return acc;
          }, {})
        : {}),
    }),
    [fields]
  );

  const [searchState, setSearchState] = useState(initialSearchState);

  const [files, setFiles] = useState<Record<string, any[]>>(defaultSetFiles);

  const fieldRefs = useMemo(
    () => Object.fromEntries(
      Object.keys(fields.types).map((field) => [field, React.createRef()])
    ),
    [fields.types]
  );

  const uninitializedFields = data
    ? Object.keys(fields.types).filter((field) => !isInitialized[field])
    : [];
  if (uninitializedFields.length) {
    const formData: Record<string, any> = {};
    const initialized = { ...isInitialized };
    const initialFiles = { ...files };
    for (const field of uninitializedFields) {
      initialized[field] = true;
      formData[field] = data[field];
      if (
        [FIELD_TYPES.VIDEO_UPLOADER, FIELD_TYPES.IMAGE_UPLOADER, FIELD_TYPES.DOCUMENT_UPLOADER].includes(fields.types[field]) &&
        !files[field]?.length && data[field]
      ) {
        initialFiles[field] = [{
          id: data.id,
          file: {
            id: data.id,
            name: data[field],
            src: s3File(`${fields.options[field].path}/${data[field]}`),
          },
        }];
      }
    }
    setIsInitialized(initialized);
    setFiles(initialFiles);
    setSearchState({
      ...searchState,
      ...Object.keys(searchState).reduce((acc: Record<string, any>, field: string) => {
        acc[field] = formData[field] !== undefined ? true : searchState[field];
        return acc;
      }, {}),
    });
    setFormState((prev: any) => ({ ...prev, ...formData, _id: data._id }));
  }

  // Search params effect
  useEffect(() => {
    const searchFields = Object.keys(searchState).filter((field) => searchState[field]);
    params.forEach((_, key) => {
      if (key.startsWith("panel.") && !searchFields.includes(key.replace("panel.", ""))) {
        params.delete(key);
      }
    });
    if (searchFields.length) {
      searchFields.forEach((field) => {
        params.set(`panel.${field}`, formState[field]);
      });
      replace(`${pathname}?${params.toString()}`);
    }
  }, [searchState, formState, fields.search, pathname, replace, params]);

  const [forceClose, setForceClose] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const savingRef = useRef(false);

  // Memoized handlers
  const resetPanel = useCallback(() => {
    setFormState({});
    setInternalState({});
    setOpen("");
    setFiles({ ...defaultSetFiles });
    setIsInitialized({ ...defaultIsInitialized });
    const searchFields = Object.keys(searchState).filter((field) => searchState[field]);
    if (searchFields.length) {
      searchFields.forEach((field) => {
        params.delete(`panel.${field}`);
      });
      replace(`${pathname}?${params.toString()}`);
    }
    setSearchState({
      ...(fields?.search
        ? Object.keys(fields.search).reduce(
            (acc: Record<string, any>, field: string) => ({
              ...acc,
              [field]: false,
            }),
            {}
          )
        : {}),
    });
  }, [
    defaultSetFiles,
    defaultIsInitialized,
    searchState,
    params,
    pathname,
    replace,
    fields,
    setOpen,
  ]);

  const onActionHandler = useCallback(async () => {
    onAction(data);
  }, [onAction, data]);

  const onCloseHandler = useCallback(() => {
    setForceClose(false);
    setSaveError(false);
    resetPanel();
    onClose(null);
  }, [resetPanel, onClose]);

  const onSaveHandler = useCallback(async (publishNow = false) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(false);
    try {
      const values = publishNow
        ? { ...formState, published: true, publishAt: new Date().toISOString() }
        : formState;
      const saved = await onSave(values, files, ids);
      if (saved) {
        setForceClose(true);
        resetPanel();
        onClose(saved);
      } else {
        setSaveError(true);
      }
    } catch (error) {
      console.error("Error saving form:", error);
      setSaveError(true);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [onSave, formState, files, ids, resetPanel, onClose]);

  const onInputHandler = useCallback(
    (field: string | string[], value: any) => {
      let newFormState = { ...formState };

      if (field instanceof Array) {
        field.forEach((f: string, index: number) => {
          newFormState[f] = value[index];
        });
      }
      if (typeof field === "string") {
        if (fields?.search && Object.keys(fields.search).includes(field)) {
          let newSearchState = { ...searchState };

          if (fields?.search[field]?.deletes) {
            fields.search[field].deletes.forEach((deleteField: string) => {
              newFormState[deleteField] = null;
              newSearchState[deleteField] = false;
            });
          }

          newSearchState[field] = true;
          setSearchState(newSearchState);
        }

        newFormState[field] = value;
      }

      setFormState((prevState: Record<string, any>) => ({ ...prevState, ...newFormState }));
    },
    [formState, fields, searchState]
  );

  const onAddFileHandler = useCallback((field: string, uploadedFiles: any) => {
    const processedFiles = uploadedFiles.map((file: any) => ({
      file: file,
      id: uuid(),
    }));

    setFiles((prevFiles) => ({
      ...prevFiles,
      [field]: processedFiles,
    }));

    setFormState((prevState: Record<string, any>) => ({
      ...prevState,
      [field]: uploadedFiles,
    }));
  }, []);

  const onRemoveFileHandler = useCallback((field: string, fileObj: Record<string, any>) => {
    setFiles((prevFiles) => {
      const updatedFiles = { ...prevFiles };
      const index = updatedFiles[field].findIndex(
        (file: Record<string, any>) => file.id === fileObj.id
      );
      if (index !== -1) {
        updatedFiles[field] = updatedFiles[field].filter((_, i) => i !== index);
      }
      return updatedFiles;
    });

    setFormState((prevFormState: Record<string, any>) => {
      const newFormState = { ...prevFormState };
      if (fields.types[field] === FIELD_TYPES.DOCUMENT_UPLOADER) {
        newFormState[field] = "";
      } else {
        delete newFormState[field];
      }
      return newFormState;
    });
  }, [fields.types]);

  const onInternalStateHandler = useCallback((field: any, value: any) => {
    setInternalState((prevState) => {
      const newInternalState: Record<string, any> = {
        ...prevState,
      };

      if (field instanceof Array) {
        field.forEach((f: string) => {
          newInternalState[f] = value[f];
        });
      } else {
        newInternalState[field] = value;
      }
      return newInternalState;
    });
  }, []);

  const renderFields = useCallback(
    (useFields: Record<string, any>) => (
      <Section className="wrapper-fields" level={5}>
        {Object.keys(useFields.types).map((field: string, index: number) => {
          const fieldProps = {
            field,
            key: "field-" + index,
            type: useFields.types[field],
            value: data?.[field] || useFields.options[field]?.value,
            translations,
            files,
            fields: useFields,
            formState,
            internalState,
            methods,
            params,
            pathname,
            renders,
            replace,
            ref: fieldRefs[field],
            onAddFileHandler,
            onInputHandler,
            onRemoveFileHandler,
            onInternalStateHandler,
            onFormStateHandler: setFormState,
            onRemoveHandler: onRemoveFileHandler,
          };
          const renderedField = renderField(fieldProps);
          return (
            <Fragment key={"fragment-" + index}>
              {typeof renderedField === "function"
                ? (renderedField as Function)(fieldProps)
                : renderedField}
            </Fragment>
          );
        })}
      </Section>
    ),
    [
      data,
      translations,
      files,
      formState,
      internalState,
      methods,
      params,
      pathname,
      renders,
      fieldRefs,
      replace,
      onAddFileHandler,
      onInputHandler,
      onRemoveFileHandler,
      onInternalStateHandler,
    ]
  );

  const renderGroups = useCallback(
    (useFields: Record<string, any>) => (
      <Section level={5}>
        <Accordion>
          {Object.keys(useFields.groups).map((groupKey: string, groupIndex: number) => {
            const label = translations?.groups?.[groupKey] || `group.${groupKey}`;
            const groupFields = {
              ...useFields,
              types: useFields.groups[groupKey].reduce(
                (acc: Record<string, any>, field: string) => {
                  acc[field] = useFields.types[field];
                  return acc;
                },
                {}
              ),
            };
            return (
              <AccordionItem
                key={`group-${groupKey}`}
                title={<Heading>{label}</Heading>}
                open={groupIndex === 0}
              >
                {renderFields(groupFields)}
              </AccordionItem>
            );
          })}
        </Accordion>
      </Section>
    ),
    [translations, renderFields]
  );

  const getContent = useCallback(
    (contentData: any = null) => {
      const useFields = open === "batchEdit" ? multiFields : fields;
      return (
        <>
          <Section className="fields" level={4}>
            <Form>
              <Stack gap={4}>
                {open === ACTIONS?.BATCH_EDIT && ids?.length ? (
                  <>
                    <Heading>
                      {translations.listPanel.batchEdit.title}
                      <br />
                      <p className="cds--paragraph cds--label">
                        {translations.listPanel.batchEdit.subtitle}{" "}
                        {ids && ids.length > 1
                          ? t(translations.listPanel.batchEdit.description, {
                              total: ids.length,
                            })
                          : items.find((item) => item.id === ids?.at(0))?.full_name}
                      </p>
                    </Heading>
                  </>
                ) : translations?.panels?.title ? (
                  <Heading>{translations?.panels?.title}</Heading>
                ) : null}
                {useFields?.groups ? renderGroups(useFields) : renderFields(useFields)}
                {saveError && <p role="alert">{translations.saveError || "No se ha podido guardar"}</p>}
              </Stack>
            </Form>
          </Section>
          <footer>
            <Button disabled={saving} onClick={() => onSaveHandler()}>{translations.save}</Button>
            {publishNowLabel && open !== ACTIONS?.BATCH_EDIT && (
              <Button disabled={saving} kind="secondary" onClick={() => onSaveHandler(true)}>{publishNowLabel}</Button>
            )}
          </footer>
        </>
      );
    },
    [
      open,
      multiFields,
      fields,
      ACTIONS?.BATCH_EDIT,
      ids,
      translations,
      items,
      renderGroups,
      renderFields,
      onSaveHandler,
      publishNowLabel,
      saving,
      saveError,
    ]
  );

  // Memoize content to avoid recalculation
  const content = useMemo(
    () => (data || (ids?.length && open === ACTIONS?.BATCH_EDIT) ? getContent(data) : null),
    [data, ids, open, ACTIONS?.BATCH_EDIT, getContent]
  );

  return (
    <>
      <Panel
        onAction={onActionHandler}
        actionIcon={action}
        actionLabel={actionLabel}
        onClose={onCloseHandler}
        translations={translations}
        forceClose={forceClose}
      >
        {content}
      </Panel>
    </>
  );
}

export default React.memo(ListPanel);
