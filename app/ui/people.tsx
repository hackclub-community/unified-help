"use client";

import {
  Avatar,
  Badge,
  Button,
  ComboBox,
  EmptyState,
  Input,
  type Key,
  Label,
  ListBox,
  Modal,
  Skeleton,
  Table,
  toast,
  Tooltip,
  WarningIcon,
} from "@heroui/react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleQuestionMarkIcon,
  PlusIcon,
  ShieldIcon,
  TriangleAlertIcon,
  UserIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ProgramWithAssignees } from "../lib/types";
import {
  addAsHelper,
  demoteHelper,
  lookupSlackUser,
  promoteHelper,
  reassignPoc,
  removeHelper,
} from "../lib/actions";
import {
  searchSlackUsers,
  SlackUserSearchResult,
} from "../lib/resolve-slack-entity";

const slackUserLabel = (u: SlackUserSearchResult) =>
  u.displayName || u.realName || u.name || u.id;

export default function PeopleUI({
  program,
  isAdmin,
}: {
  program: ProgramWithAssignees;
  isAdmin: boolean;
}) {
  const [slackQuery, setSlackQuery] = useState("");
  const [selectedSlackUser, setSelectedSlackUser] =
    useState<SlackUserSearchResult | null>(null);
  const [slackResults, setSlackResults] = useState<SlackUserSearchResult[]>([]);
  const [isSearchingSlack, setIsSearchingSlack] = useState(false);
  const isPocUser = (userId: string) => userId === program.poc?.id;
  const isPocSlackUser = (slackId: string) =>
    slackId === program.poc?.slackUserId;

  useEffect(() => {
    const query = slackQuery.trim();
    if (selectedSlackUser && slackQuery === slackUserLabel(selectedSlackUser)) {
      return;
    }
    if (query.length < 2) {
      setSlackResults([]);
      setIsSearchingSlack(false);
      return;
    }
    let cancelled = false;
    setIsSearchingSlack(true);
    const timeout = setTimeout(async () => {
      try {
        const results = await searchSlackUsers(query);
        if (!cancelled) setSlackResults(results);
      } catch {
        if (!cancelled) setSlackResults([]);
      } finally {
        if (!cancelled) setIsSearchingSlack(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [slackQuery, selectedSlackUser]);

  function handleSlackUserSelect(key: Key | null) {
    const user = slackResults.find((u) => u.id === key) ?? null;
    setSelectedSlackUser(user);
    if (user) setSlackQuery(slackUserLabel(user));
  }

  async function handleAddUserAsHelper() {
    const slackId =
      selectedSlackUser && slackQuery === slackUserLabel(selectedSlackUser)
        ? selectedSlackUser.id
        : slackQuery.trim();
    let user;
    try {
      user = await lookupSlackUser(slackId);
    } catch {
      toast("There was a problem finding this Slack user", {
        description: "Make sure the Slack user ID is correct.",
        indicator: <TriangleAlertIcon />,
        variant: "danger",
      });
      return;
    }
    try {
      await addAsHelper(slackId, program.id);
    } catch {
      toast("There was a problem linking the Slack user to the program", {
        indicator: <TriangleAlertIcon />,
        variant: "danger",
      });
      return;
    }
    toast(`Added ${user?.username} as a helper`, {
      indicator: <CheckIcon />,
      variant: "success",
    });
    setSlackQuery("");
    setSelectedSlackUser(null);
    setSlackResults([]);
  }

  async function handlePromoteUser(id: string) {
    await promoteHelper(id, program.id);
    toast("Promoted helper", {
      indicator: <CheckIcon />,
      variant: "success",
    });
  }
  async function handleDemoteUser(id: string) {
    await demoteHelper(id, program.id);
    toast("Demoted helper", {
      indicator: <CheckIcon />,
      variant: "success",
    });
  }

  async function handleReassignPoc(userId: string) {
    try {
      await reassignPoc(userId, program.id);
    } catch (e) {
      toast("Could not reassign the PoC", {
        description: e instanceof Error ? e.message : undefined,
        indicator: <TriangleAlertIcon />,
        variant: "danger",
      });
      return;
    }
    toast("Reassigned PoC", {
      indicator: <CheckIcon />,
      variant: "success",
    });
  }

  async function handleRemoveHelper(id: string) {
    await removeHelper(id, program.id);
    toast("Removed helper", {
      indicator: <CheckIcon />,
      variant: "success",
    });
  }

  return (
    <div className="flex gap-2 flex-col flex-1 min-h-0 overflow-y-auto">
      <div className="flex flex-wrap justify-between gap-4 bg-background sticky z-50 top-0 p-4">
        <div className="flex gap-4 items-center">
          <UserIcon width={32} />
          <p className="font-bold text-2xl">People</p>
        </div>
        <Modal>
          <Button>
            <PlusIcon />
            Add helper
          </Button>
          <Modal.Backdrop>
            <Modal.Container>
              <Modal.Dialog>
                <Modal.CloseTrigger />
                <Modal.Header>
                  <Modal.Heading>Add helper to {program.name}</Modal.Heading>
                </Modal.Header>
                <Modal.Body>
                  <div className="flex flex-col gap-2">
                    <ComboBox
                      fullWidth
                      allowsCustomValue
                      allowsEmptyCollection
                      menuTrigger="input"
                      inputValue={slackQuery}
                      onInputChange={setSlackQuery}
                      selectedKey={selectedSlackUser?.id ?? null}
                      onSelectionChange={handleSlackUserSelect}
                    >
                      <Label>Search for a Slack user to add</Label>
                      <ComboBox.InputGroup>
                        <Input
                          type="text"
                          variant="secondary"
                          placeholder="Search by name or enter a user ID"
                        />
                        <ComboBox.Trigger />
                      </ComboBox.InputGroup>
                      <ComboBox.Popover>
                        <ListBox
                          renderEmptyState={() => (
                            <EmptyState className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                              <span className="text-sm text-muted">
                                {isSearchingSlack
                                  ? "Searching..."
                                  : slackQuery.trim().length < 2
                                    ? "Type at least 2 characters"
                                    : "No users found"}
                              </span>
                            </EmptyState>
                          )}
                        >
                          {slackResults.map((u) => (
                            <ListBox.Item
                              key={u.id}
                              id={u.id}
                              textValue={slackUserLabel(u)}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <Avatar size="sm">
                                  <Avatar.Image
                                    src={`https://cachet.dunkirk.sh/users/${u.id}/r`}
                                    alt="Profile picture"
                                  />
                                  <Avatar.Fallback>
                                    {slackUserLabel(u).substring(0, 1)}
                                  </Avatar.Fallback>
                                </Avatar>
                                <div className="flex flex-col min-w-0">
                                  <span className="font-medium truncate">
                                    {slackUserLabel(u)}
                                  </span>
                                  {u.realName && (
                                    <span className="text-sm text-muted truncate">
                                      {u.realName}
                                    </span>
                                  )}
                                  <span className="font-mono text-xs text-muted truncate">
                                    {u.id}
                                  </span>
                                </div>
                              </div>
                            </ListBox.Item>
                          ))}
                        </ListBox>
                      </ComboBox.Popover>
                    </ComboBox>
                    <p className="text-muted text-sm">
                      You can also paste a Slack member ID. To find one, open
                      the Slack profile, click the 3 dots, and click &quot;Copy
                      member ID&quot;.
                    </p>
                  </div>
                </Modal.Body>
                <Modal.Footer>
                  <Button
                    slot="close"
                    onClick={handleAddUserAsHelper}
                    isDisabled={!slackQuery.trim()}
                  >
                    <PlusIcon />
                    Add
                  </Button>
                </Modal.Footer>
              </Modal.Dialog>
            </Modal.Container>
          </Modal.Backdrop>
        </Modal>
      </div>
      <div className="p-4">
        <Table>
          <Table.ScrollContainer className="h-full">
            <Table.Content aria-label="Assigned tickets">
              <Table.Header className="sticky top-0 z-10 bg-surface-secondary">
                <Table.Column isRowHeader>Username</Table.Column>
                <Table.Column>User ID</Table.Column>
                <Table.Column>Role</Table.Column>
                <Table.Column>Actions</Table.Column>
              </Table.Header>
              <Table.Body
                renderEmptyState={() => (
                  <EmptyState className="flex h-full w-full flex-col items-center justify-center gap-4 text-center">
                    <CircleQuestionMarkIcon className="text-muted" />
                    <span className="text-sm text-muted">No users found</span>
                  </EmptyState>
                )}
              >
                {program.assignedUsers.map((u) => (
                  <Table.Row key={u.id}>
                    <Table.Cell>
                      <div className="flex gap-2 items-center">
                        <Link
                          href={`/dashboard/profile/${u.id}/program/${program.id}`}
                          target="_blank"
                        >
                          <Avatar size="sm">
                            <Avatar.Image
                              src={`https://cachet.dunkirk.sh/users/${u.id}/r`}
                              alt="Profile picture"
                            />
                            <Avatar.Fallback>
                              {u.username.substring(0, 1)}
                            </Avatar.Fallback>
                          </Avatar>
                        </Link>
                        <Link
                          href={`/dashboard/profile/${u.id}/program/${program.id}`}
                        >
                          {u.username}
                        </Link>
                      </div>
                    </Table.Cell>
                    <Table.Cell>
                      <pre>{u.id}</pre>
                    </Table.Cell>
                    <Table.Cell>
                      <div className="flex gap-2 items-center">
                        {u.users.length > 0 &&
                          u.users[0].programsOrganizing.filter(
                            (p) => p.id === program.id,
                          ).length === 0 && (
                            <>
                              <UserIcon width={12} />
                              Registered helper
                            </>
                          )}
                        {u.users.length > 0 &&
                          u.users[0].programsOrganizing.filter(
                            (p) => p.id === program.id,
                          ).length > 0 && (
                            <>
                              <ShieldIcon width={12} />
                              Organizer
                            </>
                          )}
                        {u.users.length === 0 && (
                          <>
                            <WarningIcon width={12} />
                            Unregistered on Unified Help
                          </>
                        )}
                      </div>
                    </Table.Cell>
                    <Table.Cell>
                      <div className="flex items-center justify-end gap-2">
                        {u.users.length > 0 &&
                          u.users[0].programsOrganizing.filter(
                            (p) => p.id === program.id,
                          ).length === 0 && (
                            <Modal>
                              <Button variant="primary">
                                <ChevronUpIcon /> Make organizer
                              </Button>
                              <Modal.Backdrop>
                                <Modal.Container>
                                  <Modal.Dialog>
                                    <Modal.CloseTrigger />
                                    <Modal.Header>
                                      <Modal.Heading>
                                        Promote {u.username} from {program.name}{" "}
                                        to organizer?
                                      </Modal.Heading>
                                    </Modal.Header>
                                    <Modal.Body>
                                      <div className="flex flex-row gap-2 items-center">
                                        <Badge.Anchor>
                                          <Avatar size="sm">
                                            <Avatar.Image
                                              src={`https://cachet.dunkirk.sh/users/${u.id}/r`}
                                              alt="Profile picture"
                                            />
                                            <Avatar.Fallback>
                                              {u.username.substring(0, 1)}
                                            </Avatar.Fallback>
                                          </Avatar>
                                          <Badge
                                            color="default"
                                            placement="bottom-right"
                                            size="sm"
                                          >
                                            <ChevronUpIcon className="size-2.5" />
                                          </Badge>
                                        </Badge.Anchor>
                                        <p>
                                          Confirm you would like to promote{" "}
                                          <b>{u.username}</b> to an organizer
                                          role in <b>{program.name}</b>? They
                                          will immediately have access to modify
                                          program settings.
                                        </p>
                                      </div>
                                    </Modal.Body>
                                    <Modal.Footer>
                                      <Button
                                        slot="close"
                                        variant="primary"
                                        onClick={() =>
                                          handlePromoteUser(
                                            u.users[u.users.length - 1].id,
                                          )
                                        }
                                      >
                                        <ChevronUpIcon />
                                        Promote
                                      </Button>
                                    </Modal.Footer>
                                  </Modal.Dialog>
                                </Modal.Container>
                              </Modal.Backdrop>
                            </Modal>
                          )}
                        {u.users.length > 0 &&
                          u.users[0].programsOrganizing.filter(
                            (p) => p.id === program.id,
                          ).length > 0 &&
                          (isPocUser(u.users[u.users.length - 1].id) ? (
                            <Tooltip delay={0}>
                              <Tooltip.Trigger>
                                <Button variant="danger" isDisabled>
                                  <ChevronDownIcon /> Demote
                                </Button>
                              </Tooltip.Trigger>
                              <Tooltip.Content>
                                <p>
                                  The PoC cannot be demoted from this program
                                </p>
                              </Tooltip.Content>
                            </Tooltip>
                          ) : (
                            <Modal>
                              <Button variant="danger">
                                <ChevronDownIcon /> Demote
                              </Button>
                              <Modal.Backdrop>
                                <Modal.Container>
                                  <Modal.Dialog>
                                    <Modal.CloseTrigger />
                                    <Modal.Header>
                                      <Modal.Heading>
                                        Demote {u.username} from {program.name}?
                                      </Modal.Heading>
                                    </Modal.Header>
                                    <Modal.Body>
                                      <div className="flex flex-row gap-2 items-center">
                                        <Badge.Anchor>
                                          <Avatar size="sm">
                                            <Avatar.Image
                                              src={`https://cachet.dunkirk.sh/users/${u.id}/r`}
                                              alt="Profile picture"
                                            />
                                            <Avatar.Fallback>
                                              {u.username.substring(0, 1)}
                                            </Avatar.Fallback>
                                          </Avatar>
                                          <Badge
                                            color="danger"
                                            placement="bottom-right"
                                            size="sm"
                                          >
                                            <ChevronDownIcon className="size-2.5" />
                                          </Badge>
                                        </Badge.Anchor>
                                        <p>
                                          Confirm you would like to demote{" "}
                                          <b>{u.username}</b> to a helper role
                                          in <b>{program.name}</b>?
                                        </p>
                                      </div>
                                    </Modal.Body>
                                    <Modal.Footer>
                                      <Button
                                        slot="close"
                                        variant="danger"
                                        onClick={() =>
                                          handleDemoteUser(
                                            u.users[u.users.length - 1].id,
                                          )
                                        }
                                      >
                                        <ChevronDownIcon />
                                        Demote
                                      </Button>
                                    </Modal.Footer>
                                  </Modal.Dialog>
                                </Modal.Container>
                              </Modal.Backdrop>
                            </Modal>
                          ))}
                        {isAdmin &&
                          program.managed &&
                          u.users.length > 0 &&
                          !isPocUser(u.users[u.users.length - 1].id) && (
                            <Modal>
                              <Button variant="secondary">
                                <ShieldIcon /> Reassign PoC
                              </Button>
                              <Modal.Backdrop>
                                <Modal.Container>
                                  <Modal.Dialog>
                                    <Modal.CloseTrigger />
                                    <Modal.Header>
                                      <Modal.Heading>
                                        Reassign PoC of {program.name} to{" "}
                                        {u.username}?
                                      </Modal.Heading>
                                    </Modal.Header>
                                    <Modal.Body>
                                      <div className="flex flex-row gap-2 items-center">
                                        <Avatar size="sm">
                                          <Avatar.Image
                                            src={`https://cachet.dunkirk.sh/users/${u.id}/r`}
                                            alt="Profile picture"
                                          />
                                          <Avatar.Fallback>
                                            {u.username.substring(0, 1)}
                                          </Avatar.Fallback>
                                        </Avatar>
                                        <p>
                                          <b>{u.username}</b> will become the
                                          PoC of <b>{program.name}</b> and an
                                          organizer. The current PoC will keep
                                          their organizer role.
                                        </p>
                                      </div>
                                    </Modal.Body>
                                    <Modal.Footer>
                                      <Button
                                        slot="close"
                                        variant="primary"
                                        onClick={() =>
                                          handleReassignPoc(
                                            u.users[u.users.length - 1].id,
                                          )
                                        }
                                      >
                                        <ShieldIcon />
                                        Reassign
                                      </Button>
                                    </Modal.Footer>
                                  </Modal.Dialog>
                                </Modal.Container>
                              </Modal.Backdrop>
                            </Modal>
                          )}
                        {isPocSlackUser(u.id) ? (
                          <Tooltip delay={0}>
                            <Tooltip.Trigger>
                              <Button variant="danger" isDisabled>
                                <XIcon /> Remove
                              </Button>
                            </Tooltip.Trigger>
                            <Tooltip.Content>
                              <p>The PoC cannot be removed from this program</p>
                            </Tooltip.Content>
                          </Tooltip>
                        ) : (
                          <Modal>
                            <Button variant="danger">
                              <XIcon /> Remove
                            </Button>
                            <Modal.Backdrop>
                              <Modal.Container>
                                <Modal.Dialog>
                                  <Modal.CloseTrigger />
                                  <Modal.Header>
                                    <Modal.Heading>
                                      Remove {u.username} from {program.name}?
                                    </Modal.Heading>
                                  </Modal.Header>
                                  <Modal.Body>
                                    <div className="flex flex-row gap-2 items-center">
                                      <Badge.Anchor>
                                        <Avatar size="sm">
                                          <Avatar.Image
                                            src={`https://cachet.dunkirk.sh/users/${u.id}/r`}
                                            alt="Profile picture"
                                          />
                                          <Avatar.Fallback>
                                            {u.username.substring(0, 1)}
                                          </Avatar.Fallback>
                                        </Avatar>
                                        <Badge
                                          color="danger"
                                          placement="bottom-right"
                                          size="sm"
                                        >
                                          <XIcon className="size-2.5" />
                                        </Badge>
                                      </Badge.Anchor>
                                      <p>
                                        Confirm you would like to remove{" "}
                                        <b>{u.username}</b> from helping in{" "}
                                        <b>{program.name}</b>?
                                      </p>
                                    </div>
                                  </Modal.Body>
                                  <Modal.Footer>
                                    <Button
                                      slot="close"
                                      variant="danger"
                                      onClick={() => handleRemoveHelper(u.id)}
                                    >
                                      <XIcon />
                                      Remove
                                    </Button>
                                  </Modal.Footer>
                                </Modal.Dialog>
                              </Modal.Container>
                            </Modal.Backdrop>
                          </Modal>
                        )}
                      </div>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      </div>
    </div>
  );
}

export function PeopleSkeleton() {
  return (
    <div className="flex gap-2 flex-col flex-1 min-h-0 overflow-y-auto">
      <div className="flex flex-wrap justify-between gap-4 bg-background sticky z-50 top-0 p-4">
        <div className="flex gap-4 items-center">
          <Skeleton className="size-8 rounded-md" />
          <Skeleton className="h-7 w-32 rounded-md" />
        </div>
        <Skeleton className="h-10 w-32 rounded-md" />
      </div>
      <div className="p-4 overflow-x-auto">
        <div className="flex flex-col gap-4">
          <div className="grid min-w-[40rem] grid-cols-[1fr_12rem_11rem_14rem] gap-4 items-center">
            <Skeleton className="h-4 w-24 rounded-md" />
            <Skeleton className="h-4 w-16 rounded-md" />
            <Skeleton className="h-4 w-12 rounded-md" />
            <Skeleton className="h-4 w-16 rounded-md" />
          </div>
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="grid min-w-[40rem] grid-cols-[1fr_12rem_11rem_14rem] gap-4 items-center"
            >
              <div className="flex items-center gap-2">
                <Skeleton className="size-8 rounded-full shrink-0" />
                <Skeleton className="h-4 w-32 rounded-md" />
              </div>
              <Skeleton className="h-4 w-28 rounded-md" />
              <div className="flex items-center gap-2">
                <Skeleton className="size-3 rounded-full shrink-0" />
                <Skeleton className="h-4 w-24 rounded-md" />
              </div>
              <div className="flex items-center justify-end gap-2">
                <Skeleton className="h-8 w-24 rounded-md" />
                <Skeleton className="h-8 w-20 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
