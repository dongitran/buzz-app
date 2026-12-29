import { createLibrary } from "@openuidev/react-lang";
import { Button, Buttons } from "./buttons";
import { BarChart, PieChart, Series } from "./charts";
import { CheckBoxGroup, CheckBoxItem, RadioGroup, RadioItem } from "./choices";
import {
  Col,
  MetricIndicatorInline,
  OverviewCardBlock,
  OverviewCardItem,
  Table,
  Text,
} from "./data";
import { Input, Select, SelectItem, TextArea } from "./fields";
import { Form, FormControl } from "./form";
import {
  Callout,
  Card,
  CardHeader,
  Separator,
  Stack,
  Tag,
  TagBlock,
  TextContent,
} from "./layout";
import {
  Accordion,
  AccordionItem,
  Steps,
  StepsItem,
  TabItem,
  Tabs,
} from "./sections";

/** Every component a block may name. Another one leaves its place empty, and
 * the block says so. */
export const library = createLibrary({
  root: "Stack",
  components: [
    Stack,
    Card,
    CardHeader,
    Callout,
    TextContent,
    Separator,
    TagBlock,
    Tag,
    Accordion,
    AccordionItem,
    Tabs,
    TabItem,
    Steps,
    StepsItem,
    Table,
    Col,
    Text,
    MetricIndicatorInline,
    OverviewCardBlock,
    OverviewCardItem,
    BarChart,
    PieChart,
    Series,
    Buttons,
    Button,
    Form,
    FormControl,
    Input,
    TextArea,
    Select,
    SelectItem,
    RadioGroup,
    RadioItem,
    CheckBoxGroup,
    CheckBoxItem,
  ],
});
