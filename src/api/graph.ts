import { graphql } from './client';
import type { ObjectPropertyInput, PropertyKind } from './objects';
import { t } from '../i18n';

export type WorkflowStatus = 'DRAFT' | 'PUBLISHED';
/** What outline a node is drawn with. Picture only: nothing runs differently. */
export type NodeShape = 'RECTANGLE' | 'ROUNDED' | 'PILL' | 'NOTCHED' | 'HEXAGON' | 'CIRCLE' | 'TRIANGLE' | 'STAR';

export type NodeKind = 'TRIGGER' | 'AGENT' | 'ACTION' | 'CONDITION' | 'OBJECT' | 'SESSION' | 'IMAGE' | 'DECISION' | 'WORKFLOW';

/** The kinds of question a decision model answers. Issue #577. */
export type DecisionQuestionKind = 'CHOICE' | 'SCORE' | 'NOUL';

/** One option of a choice, one level of a score, or one side (`true`/`false`) of a noul. */
export interface DecisionOption {
  name: string;
  /** What the model reads to tell it apart; empty uses the name. */
  description: string;
}

/** One question a DECISION node asks; its answer comes back under `key`. */
export interface DecisionQuestion {
  key: string;
  kind: DecisionQuestionKind;
  instructions: string;
  options: DecisionOption[];
}


/**
 * Which side of a node its input and output sit on.
 *
 * Layout only - it moves the handles and nothing else - so a graph can run
 * down a screen instead of off the side of it.
 */
export type NodeOrientation = 'LEFT_TO_RIGHT' | 'TOP_TO_BOTTOM' | 'RIGHT_TO_LEFT' | 'BOTTOM_TO_TOP';

export interface GraphNode {
  /** Stable within a workflow; what edges refer to. */
  key: string;
  kind: NodeKind;
  name: string;
  description: string | null;
  /** The agent an AGENT node instances; the agent supplies its model. */
  agentId: string | null;
  /** The trigger definition a TRIGGER node instances; null until one is picked. */
  triggerId: string | null;
  /** The action an ACTION node instances; null until one is picked. */
  actionId: string | null;
  /** The condition a CONDITION node asks; null until one is picked. */
  conditionId: string | null;
  /**
   * The saved shape an OBJECT node makes; null is a shape of the node's own,
   * whose fields are simply the ones it holds.
   */
  objectId?: string | null;
  /**
   * The shape an AGENT node's answer is held to; null is prose. Set, the model
   * must answer a JSON object matching that workspace Object, and the node's
   * outputs grow a field per entry of it. Meaningless on every other kind.
   */
  outputObjectId?: string | null;
  /**
   * The object node on this graph an AGENT node's answer is saved into, by
   * that node's key. The shape is then derived from the target at every save,
   * overriding whatever outputObjectId is sent beside it.
   */
  outputNodeKey?: string | null;
  /** The image model an IMAGE node draws with; null until one is picked. */
  imageModelId?: string | null;
  /**
   * What an IMAGE node asks of the drawing beyond its prompt: the size as
   * WIDTHxHEIGHT in pixels, the quality and the style, each as the word the
   * image endpoint takes. Null is the model's own default. The server holds
   * each to what the node's model takes - see `fetchImageModelParameters`.
   */
  imageSize?: string | null;
  imageQuality?: string | null;
  imageStyle?: string | null;
  /** The decision model a DECISION node asks; null until one is picked. */
  decisionModelId?: string | null;
  /** What a DECISION node asks, in order. */
  decisionQuestions?: DecisionQuestion[];
  /** The key of the CHOICE question whose answer picks the edge; null only answers. */
  decisionBranchQuestion?: string | null;
  /** How sure an answer has to be to be taken, 0 to 1; null takes every answer. */
  decisionThreshold?: number | null;
  /** The workflow a WORKFLOW node runs; null until one is picked. */
  calledWorkflowId?: string | null;
  /**
   * What this node calls what it produces, so a later node can point a
   * reference at it. Null hands the output on unchanged.
   */
  outputName?: string | null;
  /** Which icon the canvas draws on this node; a name from the interface's own set. */
  icon?: string | null;
  /** Which way round the node faces; null is the left-to-right it always was. */
  orientation?: NodeOrientation | null;
  /** What outline the canvas draws it with; null is the plain card. */
  shape?: NodeShape | null;
  /**
   * What a condition node's two ways out are called.
   *
   * Null means the default - Yes and No - which is what most conditions want.
   * "Escalate" and "File it" is what makes a graph legible at a glance, so the
   * words belong to the node rather than to the edges leaving it.
   */
  yesLabel?: string | null;
  noLabel?: string | null;
  /**
   * Whether this node has a second way out for the case where it fails.
   *
   * On, the node grows a FAILURE handle and a run that could not do the work
   * follows that edge instead of stopping. An action and an agent have one -
   * both call something outside the graph and both fail for reasons the graph
   * knows nothing about; every other kind ignores it.
   */
  fallbackEnabled?: boolean;
  /**
   * On an agent node, whether what the agent says while it works is handed on to
   * the nodes after it as it is written. On unless switched off.
   */
  streamOutput?: boolean;
  /**
   * How many times in all a run may attempt this node; null or 1 is once.
   * Held between 1 and 10 by the server. A failure the server has already
   * settled - a channel that does not exist, a model that refused the request
   * for what it said - never spends one of them.
   */
  retryAttempts?: number | null;
  /** The wait before the second attempt, in seconds; null is none. */
  retryBackoffSeconds?: number | null;
  /**
   * What that wait is multiplied by after each attempt; null is one.
   *
   * One repeats the wait, two doubles it, and the numbers between are the
   * curves a checkbox could not say. However steep it is, the server caps a
   * single wait at an hour.
   */
  retryMultiplier?: number | null;
  /**
   * The most any one wait may come to, in seconds; null is the server's hour.
   * Kept only under a multiplier above one, since a wait that never grows is
   * not bounded by a ceiling but shortened by it.
   */
  retryMaxWaitSeconds?: number | null;
  /**
   * The fraction of a wait that may be taken off it at random; null is none.
   * Downward only, so every other number here stays an upper bound.
   */
  retryJitter?: number | null;
  /**
   * The longest this node may go on being attempted for, in seconds, work
   * included; null is no limit beyond the attempts. A node that reaches it
   * stops with the attempts it had left unspent.
   */
  retryBudgetSeconds?: number | null;
  /**
   * How many times a run does this node's work in one pass, each time handed
   * what the one before produced; null is once. Kept on an action or an agent.
   */
  repeatTimes?: number | null;
  /**
   * Whether what this node hands on is the workflow's output: what a run of it
   * returns, kept on the run and read by a feed or an API caller. At most one
   * node of a graph; the server refuses a second.
   */
  workflowOutput?: boolean;
  /**
   * How long one attempt of this node's work may take, in seconds, a wait
   * inside it included; null is as long as it takes. Not on a trigger or an
   * object node, which do no work to time.
   */
  timeoutSeconds?: number | null;
  /**
   * Whether a run does this node's work.
   *
   * Off, the node stays on the graph with its lines and a run walks straight
   * through it: the step is recorded as skipped and what reached it is handed
   * on unchanged. For switching one piece off while the rest is tried. Absent
   * is on, which is what every node was; the server refuses it off on a
   * trigger.
   */
  enabled?: boolean;
  /**
   * What this node passes, decided here rather than on the definition. Seeded
   * from the action when one is picked; editing it touches only this node.
   */
  mappings?: NodeMapping[];
  /** What the node needs; the server reads it off the catalogue entry. */
  inputs?: GraphPort[];
  /** What it hands on. */
  outputs?: GraphPort[];
  x: number;
  y: number;
}

/** One parameter and what the node puts in it: an expression, or a plain value. */
/** Whether a parameter holds something written or something read from the run. */
export type MappingMode = 'VALUE' | 'REFERENCE';

/** One parameter and what fills it: a written value, or a field read from the run. */
export interface NodeMapping {
  name: string;
  /** The written value, or the field a reference reads. */
  expression: string;
  mode: MappingMode;
  /** Which node produces the referenced field; what the canvas draws a line from. */
  sourceNodeKey?: string | null;
  /**
   * What this field holds, where the node is the one naming it.
   *
   * An Object node with no saved shape carries fields of its own, and this is
   * what one of them is - the three parts a saved object's property has, asked
   * in the other place somebody names a field. Absent on every other mapping: a
   * parameter belonging to a function or a condition is typed by the definition
   * it belongs to.
   */
  fieldKind?: PropertyKind | null;
  /** What a list holds, where the kind is `ARRAY` and it holds scalars. */
  fieldElementKind?: PropertyKind | null;
  /** The object it points at, where it is one of those or a list of them. */
  fieldRefObjectId?: string | null;
  /**
   * The fields of an object defined in place, where the kind is OBJECT or
   * ARRAY and nothing is pointed at. Read in the input's shape, without a
   * `display`, because what is read is sent straight back on save.
   */
  fieldProperties?: ObjectPropertyInput[] | null;
}

/** How much a problem matters: an error is refused on save, a warning is advice. */
export type GraphProblemSeverity = 'ERROR' | 'WARNING';

export interface GraphProblem {
  severity: GraphProblemSeverity;
  /** The node it is about; an edge is reported against the node it reaches. */
  nodeKey: string;
  message: string;
}

/** What a node needs or hands on, read off whatever it points at. */
export interface GraphPort {
  name: string;
  type: string;
  display: string;
}

/**
 * Which way out of its source an edge leaves by.
 *
 * YES or NO out of a condition, FAILURE out of an action or an agent that
 * handles its own failure. The happy path is deliberately not marked: it stays
 * the unmarked edge it has always been, so switching a fallback on adds a line
 * rather than rewriting the one already drawn.
 */
export type EdgeBranch = 'YES' | 'NO' | 'FAILURE' | 'OPTION' | 'UNSURE';

export interface GraphEdge {
  source: string;
  target: string;
  /**
   * The answer this edge carries, or absent for every edge that is not
   * leaving a condition - which is most of them, and every edge drawn before
   * branches existed.
   */
  branch?: EdgeBranch | null;
  /** Which option of a decision an OPTION edge leaves by. */
  option?: string | null;
}

export interface WorkflowGraph {
  workflowId: string;
  name: string;
  description: string | null;
  status: WorkflowStatus;
  /**
   * Whether the workspace has it switched on. Off means nothing starts it by
   * itself - no trigger, no schedule, no tool call - while Run still does.
   */
  enabled: boolean;
  /**
   * The assignment `enabled` belongs to, so the editor can change it.
   *
   * `setWorkflowEnabled` takes the assignment rather than the workflow: a
   * definition may be assigned to several workspaces and each switches it on or
   * off for itself. Null where this workspace has no assignment.
   */
  assignmentId: string | null;
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** What the graph is missing, worst first; empty when it holds together. */
  problems: GraphProblem[];
  /** How many times the draft has been saved; what the editor saves against. Issue #645. */
  revision: number;
  /** How long the editor waits after the last change before it saves, in milliseconds. */
  autosaveMillis: number;
}

/* A node field's own fields, in the input's shape, as deep as the server reads. */
const FIELD_FIELDS = 'name kind refObjectId elementKind description';
const FIELD_TREE = Array.from({ length: 8 }).reduce<string>((inner) => `${FIELD_FIELDS} properties { ${inner} }`, FIELD_FIELDS);

const GRAPH_FIELDS = `
  workflowId
  name
  description
  status
  enabled
  assignmentId
  nodes {
    key kind name description agentId triggerId actionId conditionId objectId outputObjectId outputNodeKey imageModelId imageSize imageQuality imageStyle outputName icon orientation shape
    decisionModelId decisionBranchQuestion decisionThreshold calledWorkflowId
    decisionQuestions { key kind instructions options { name description } }
    yesLabel noLabel fallbackEnabled streamOutput retryAttempts retryBackoffSeconds
    retryMultiplier retryMaxWaitSeconds retryJitter retryBudgetSeconds repeatTimes timeoutSeconds enabled workflowOutput x y
    mappings { name expression mode sourceNodeKey fieldKind fieldElementKind fieldRefObjectId fieldProperties { ${FIELD_TREE} } }
    inputs { name type display }
    outputs { name type display }
  }
  edges { source target branch option }
  problems { severity nodeKey message }
  revision
  autosaveMillis
`;

const GRAPH_QUERY = `
  query WorkflowGraph($workspaceId: ID!, $workflowId: ID!) {
    workflowGraph(workspaceId: $workspaceId, workflowId: $workflowId) { ${GRAPH_FIELDS} }
  }
`;

const SAVE_GRAPH_MUTATION = `
  mutation SaveWorkflowGraph($workspaceId: ID!, $workflowId: ID!, $input: WorkflowGraphInput!) {
    saveWorkflowGraph(workspaceId: $workspaceId, workflowId: $workflowId, input: $input) { ${GRAPH_FIELDS} }
  }
`;

const PREVIEW_QUERY = `
  query WorkflowGraphPreview($workspaceId: ID!, $workflowId: ID!, $input: WorkflowGraphInput!) {
    workflowGraphPreview(workspaceId: $workspaceId, workflowId: $workflowId, input: $input) { ${GRAPH_FIELDS} }
  }
`;

const PUBLISH_MUTATION = `
  mutation PublishWorkflow($workspaceId: ID!, $workflowId: ID!) {
    publishWorkflow(workspaceId: $workspaceId, workflowId: $workflowId) { ${GRAPH_FIELDS} }
  }
`;

export async function fetchWorkflowGraph(workspaceId: string, workflowId: string): Promise<WorkflowGraph> {
  const data = await graphql<{ workflowGraph: WorkflowGraph }>(GRAPH_QUERY, { workspaceId, workflowId });
  return data.workflowGraph;
}

export async function saveWorkflowGraph(
  workspaceId: string,
  workflowId: string,
  input: {
    nodes: GraphNode[];
    edges: GraphEdge[];
    /** The revision this was drawn over; refused as WorkflowGraphMoved when the draft has moved on. */
    baseRevision?: number;
    /** The open editor saving it, as it named itself on the live channel. */
    viewer?: string;
  },
): Promise<WorkflowGraph> {
  const data = await graphql<{ saveWorkflowGraph: WorkflowGraph }>(SAVE_GRAPH_MUTATION, {
    workspaceId,
    workflowId,
    input,
  });
  return data.saveWorkflowGraph;
}

/**
 * What the graph on screen would be, without writing it down.
 *
 * The same answer a save gives — what each node needs and gives, and what is
 * wrong with the shape — so the editor can show both while a workflow is still
 * being drawn rather than only after it has been saved.
 */
export async function fetchWorkflowGraphPreview(
  workspaceId: string,
  workflowId: string,
  input: { nodes: GraphNode[]; edges: GraphEdge[] },
): Promise<WorkflowGraph> {
  const data = await graphql<{ workflowGraphPreview: WorkflowGraph }>(PREVIEW_QUERY, {
    workspaceId,
    workflowId,
    input,
  });
  return data.workflowGraphPreview;
}

/**
 * What the action suggests for a node just pointed at it. Asked when the action
 * is picked, so the panel can show parameters before anything has been saved.
 */
export async function fetchActionParameterDefaults(
  workspaceId: string,
  actionId: string,
): Promise<NodeMapping[]> {
  const data = await graphql<{ actionParameterDefaults: NodeMapping[] }>(
    `query ActionParameterDefaults($workspaceId: ID!, $actionId: ID!) {
       actionParameterDefaults(workspaceId: $workspaceId, actionId: $actionId) { name expression mode sourceNodeKey }
     }`,
    { workspaceId, actionId },
  );
  return data.actionParameterDefaults;
}

/** How an image parameter is asked for: one word off a list, or a width and a height. */
export type ImageParameterKind = 'CHOICE' | 'DIMENSIONS';

/**
 * One parameter an image model's endpoint takes, and the values it takes for it.
 *
 * Only the parameters the endpoint takes come back, so the panel draws one
 * control per entry and nothing for the rest: DALL-E 3 gets a size, a quality
 * and a style; gpt-image-1 a size and a quality; a self-hosted model a width
 * and a height. Issue #431.
 */
export interface ImageParameterSpec {
  /** `size`, `quality` or `style`. */
  name: string;
  kind: ImageParameterKind;
  /** What a CHOICE may be, as the endpoint spells it; empty for DIMENSIONS. */
  choices: string[];
  /** The bounds DIMENSIONS take, in pixels; null on a CHOICE. */
  minSide: number | null;
  maxSide: number | null;
  step: number | null;
}

/** What this model's endpoint takes beyond a prompt. Asked when a model is picked on an image node. */
export async function fetchImageModelParameters(modelId: string): Promise<ImageParameterSpec[]> {
  const data = await graphql<{ imageModelParameters: ImageParameterSpec[] }>(
    `query ImageModelParameters($modelId: ID!) {
       imageModelParameters(modelId: $modelId) { name kind choices minSide maxSide step }
     }`,
    { modelId },
  );
  return data.imageModelParameters;
}

export async function publishWorkflow(workspaceId: string, workflowId: string): Promise<WorkflowGraph> {
  const data = await graphql<{ publishWorkflow: WorkflowGraph }>(PUBLISH_MUTATION, { workspaceId, workflowId });
  return data.publishWorkflow;
}

/** The label shown above the node name, and its accent colour. */
export const NODE_KIND_LABEL: Record<NodeKind, string> = {
  TRIGGER: 'Trigger',
  AGENT: t('LLM Agent'),
  ACTION: 'Action',
  CONDITION: 'Condition',
  OBJECT: 'Object',
  SESSION: t('LLM Session'),
  // "Image model", because the node runs one - the way LLM Agent and LLM
  // Session name what they run rather than what they make. "Image" on its own
  // read as a picture on the canvas.
  IMAGE: t('Image model'),
  // "Decision" rather than "Decision model": it runs on a chat model too.
  DECISION: t('Decision'),
  WORKFLOW: t('Workflow'),
};

