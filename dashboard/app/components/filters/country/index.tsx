"use client";

import { Select } from "@/app/components";
import { Countries } from "@/app/services/countries";
import { Option } from "@/types/option";
import { useEffect, useState } from "react";

export default function CountryFilter({
  selected = -1,
  disabled = false,
  removable = false,
  isFilter = false,
  onChange = () => true,
  onSelect = () => true,
}: Readonly<{
  selected?: string | number;
  disabled?: boolean;
  removable?: boolean;
  isFilter?: boolean;
  onChange?: Function;
  onSelect?: Function;
}>) {
  const [items, setItems] = useState<Array<{ id: string | number }>>([]);
  const [selectedValue, setSelectedValue] = useState(selected);
  const [previousSelection, setPreviousSelection] = useState({ items, selected });
  if (previousSelection.items !== items || previousSelection.selected !== selected) {
    setPreviousSelection({ items, selected });
    const option = selected !== -1 ? items.find((item) => item.id === selected) : undefined;
    if (option) setSelectedValue(option.id);
  }
  const [selectItems, setSelectItems]: [Option[], Function] = useState([]);

  useEffect(() => {
    const getItems = async () => {
      const queryItems = (await Countries.getAll()).items;
      setItems(queryItems);
      setSelectItems(
        queryItems.map((item: any) => ({
          ...item,
          key: item.id,
          value: item.id,
          text: item.name,
        }))
      );
    };
    getItems();
  }, []);

  return (
    <Select
      disabled={disabled}
      removable={removable}
      selected={selectedValue}
      items={selectItems}
      placeholder="País"
      field="country_id"
      onChange={onChange}
      isFilter={isFilter}
      onSelect={onSelect}
    />
  );
}
