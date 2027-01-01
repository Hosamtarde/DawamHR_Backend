import { createE2eContext, E2eContext, settle } from '../support/app-factory';
import { cleanDatabase } from '../support/database';
import { Factory, Org, SeededUser } from '../support/factories';
import { Api, data, message } from '../support/e2e';
import { AssignedTaskEntity } from '../../src/modules/tasks/assigned-task.entity';
import { NotificationType, TaskStatus } from '../../src/common/enums/enums';

describe('Tasks (e2e)', () => {
  let ctx: E2eContext;
  let api: Api;
  let org: Org;
  let factory: Factory;
  let taskId: number;

  const newTask = (assignees: number[]) => ({
    task_title: 'Quarterly inventory',
    description: 'Count the stock',
    deadline: '2030-01-31',
    task_priority: 'high',
    assigned_user_ids: assignees,
  });

  beforeAll(async () => {
    ctx = await createE2eContext();
    api = new Api(ctx);
    await cleanDatabase(ctx.dataSource);
    factory = new Factory(ctx.dataSource);
    org = await factory.org();
    await api.prepare(
      org.hr,
      org.manager,
      org.otherManager,
      org.employee,
      org.employee2,
      org.outsider,
    );
  });

  afterAll(async () => {
    await settle();
    await ctx.close();
  });

  const typesOf = async (user: SeededUser) => {
    await settle();
    const res = await api.by(user, 'get', '/notifications').expect(200);
    return data<{ data: { type: string }[] }>(res).data.map((n) => n.type);
  };

  it('a manager creates a task for two team members, who are notified', async () => {
    const res = await api
      .by(org.manager, 'post', '/tasks')
      .send(newTask([org.employee.user_id, org.employee2.user_id]))
      .expect(201);
    const task = data<{
      task_id: number;
      task_status: string;
      assigned_by: number;
    }>(res);
    expect(task).toMatchObject({
      task_status: TaskStatus.TODO,
      assigned_by: org.manager.user_id,
    });
    taskId = task.task_id;
    expect(await typesOf(org.employee)).toContain(
      NotificationType.TASK_ASSIGNED,
    );
    expect(await typesOf(org.employee2)).toContain(
      NotificationType.TASK_ASSIGNED,
    );
  });

  it('the assignee sees the task; someone outside does not', async () => {
    const list = await api.by(org.employee, 'get', '/tasks').expect(200);
    expect(
      data<{ data: { task_id: number }[] }>(list).data.map((t) => t.task_id),
    ).toContain(taskId);
    await api.by(org.employee, 'get', `/tasks/${taskId}`).expect(200);
    await api.by(org.outsider, 'get', `/tasks/${taskId}`).expect(403);
    const outsiderList = await api
      .by(org.outsider, 'get', '/tasks')
      .expect(200);
    expect(data<{ total: number }>(outsiderList).total).toBe(0);
  });

  it('an assignee reports progress; a non-assignee cannot', async () => {
    const res = await api
      .by(org.employee, 'put', `/tasks/${taskId}/completion`)
      .send({ completion_percentage: 60 })
      .expect(200);
    expect(data(res)).toMatchObject({ completion_percentage: 60 });
    const denied = await api
      .by(org.outsider, 'put', `/tasks/${taskId}/completion`)
      .send({ completion_percentage: 10 })
      .expect(403);
    expect(message(denied)).toBe('You are not assigned to this task');
  });

  it('employees cannot change the status or edit the task', async () => {
    await api
      .by(org.employee, 'put', `/tasks/${taskId}/status`)
      .send({ status: TaskStatus.COMPLETED })
      .expect(403);
    await api
      .by(org.employee, 'put', `/tasks/${taskId}`)
      .send({ task_title: 'x' })
      .expect(403);
  });

  it('the manager changes the status and the assignees hear about it', async () => {
    const res = await api
      .by(org.manager, 'put', `/tasks/${taskId}/status`)
      .send({ status: TaskStatus.IN_PROGRESS })
      .expect(200);
    expect(data(res)).toMatchObject({ task_status: TaskStatus.IN_PROGRESS });
    expect(await typesOf(org.employee2)).toContain(
      NotificationType.TASK_STATUS_CHANGED,
    );
  });

  it('the manager edits the title and keeps the rest', async () => {
    const res = await api
      .by(org.manager, 'put', `/tasks/${taskId}`)
      .send({ task_title: 'Year-end inventory' })
      .expect(200);
    expect(data(res)).toMatchObject({
      task_title: 'Year-end inventory',
      description: 'Count the stock',
      task_priority: 'high',
    });
  });

  it('a manager outside the team cannot touch it', async () => {
    await api
      .by(org.otherManager, 'put', `/tasks/${taskId}/status`)
      .send({ status: TaskStatus.CANCELLED })
      .expect(403);
  });

  it('when everyone reaches 100% the manager is told', async () => {
    for (const user of [org.employee, org.employee2]) {
      await api
        .by(user, 'put', `/tasks/${taskId}/completion`)
        .send({ completion_percentage: 100 })
        .expect(200);
    }
    expect(await typesOf(org.manager)).toContain(
      NotificationType.TASK_COMPLETED,
    );
  });

  it('a manager can cancel a task', async () => {
    const created = data<{ task_id: number }>(
      await api
        .by(org.manager, 'post', '/tasks')
        .send(newTask([org.employee.user_id]))
        .expect(201),
    );
    const res = await api
      .by(org.manager, 'put', `/tasks/${created.task_id}/status`)
      .send({ status: TaskStatus.CANCELLED })
      .expect(200);
    expect(data(res)).toMatchObject({ task_status: TaskStatus.CANCELLED });
  });

  it.each([
    ['no assignee', { assigned_user_ids: [] }],
    ['a text assignee id', { assigned_user_ids: ['7'] }],
    ['an unknown priority', { task_priority: 'urgent' }],
    ['a bad deadline', { deadline: 'soon' }],
  ])('rejects a task with %s', async (_, override) => {
    await api
      .by(org.manager, 'post', '/tasks')
      .send({ ...newTask([org.employee.user_id]), ...override })
      .expect(400);
  });

  it('rejects completion above 100 and an unknown status', async () => {
    await api
      .by(org.employee, 'put', `/tasks/${taskId}/completion`)
      .send({ completion_percentage: 101 })
      .expect(400);
    await api
      .by(org.manager, 'put', `/tasks/${taskId}/status`)
      .send({ status: 'done' })
      .expect(400);
  });

  it('forbids a manager from assigning a task outside the team', async () => {
    const res = await api
      .by(org.manager, 'post', '/tasks')
      .send(newTask([org.employee.user_id, org.outsider.user_id]))
      .expect(403);
    expect(message(res)).toBe(
      `You can only assign tasks to people who report to you. Not in your team: ${org.outsider.user_id}`,
    );
  });

  it('lets a manager assign a task to himself', async () => {
    await api
      .by(org.manager, 'post', '/tasks')
      .send(newTask([org.manager.user_id, org.employee.user_id]))
      .expect(201);
  });

  it('lets HR assign a task to anyone', async () => {
    await api
      .by(org.hr, 'post', '/tasks')
      .send(newTask([org.outsider.user_id, org.employee.user_id]))
      .expect(201);
  });

  it('rejects a duplicate assignee id with 400', async () => {
    const res = await api
      .by(org.manager, 'post', '/tasks')
      .send(newTask([org.employee.user_id, org.employee.user_id]))
      .expect(400);
    expect(message(res)).toBe('assigned_user_ids must not contain duplicates');
  });

  it('rejects an unknown assignee id with 400', async () => {
    const res = await api
      .by(org.manager, 'post', '/tasks')
      .send(newTask([org.employee.user_id, 999999]))
      .expect(400);
    expect(message(res)).toBe(
      'These assignees do not exist or are inactive: 999999',
    );
  });

  describe('assignees and progress', () => {
    interface TaskView {
      task_id: number;
      assignees: Record<string, unknown>[];
      progress: number;
    }
    let sharedId: number;
    let outsiderTaskId: number;
    let unassignedId: number;

    const person = (user: SeededUser, completion: number) => ({
      user_id: user.user_id,
      first_name: user.first_name,
      last_name: user.last_name,
      profile_image: null,
      completion_percentage: completion,
      assigned_at: expect.stringMatching(
        /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/,
      ) as string,
    });

    const listFor = async (user: SeededUser) =>
      data<{ data: TaskView[]; total: number }>(
        await api.by(user, 'get', '/tasks?limit=100').expect(200),
      );

    const fromList = async (user: SeededUser, id: number) =>
      (await listFor(user)).data.find((task) => task.task_id === id);

    beforeAll(async () => {
      const shared = await factory.task({
        assignedBy: org.manager.user_id,
        assignees: [
          { userId: org.employee.user_id, completion: 60 },
          { userId: org.employee2.user_id, completion: 65 },
        ],
      });
      const other = await factory.task({
        assignedBy: org.otherManager.user_id,
        assignees: [{ userId: org.outsider.user_id, completion: 100 }],
      });
      const unassigned = await factory.task({
        assignedBy: org.hr.user_id,
        assignees: [],
      });
      sharedId = shared.task_id;
      outsiderTaskId = other.task_id;
      unassignedId = unassigned.task_id;
    });

    it('shows every assignee and the average to HR, the manager and an assignee', async () => {
      const expected = {
        assignees: [person(org.employee, 60), person(org.employee2, 65)],
        progress: 62.5,
      };
      for (const user of [org.hr, org.manager, org.employee]) {
        const listed = await fromList(user, sharedId);
        const detail = data<TaskView>(
          await api.by(user, 'get', `/tasks/${sharedId}`).expect(200),
        );
        for (const task of [listed, detail]) {
          // toEqual: no e-mail, phone or role of an assignee may appear
          expect({
            assignees: task?.assignees,
            progress: task?.progress,
          }).toEqual(expected);
        }
      }
    });

    it('returns an empty list and 0 for a task without assignees', async () => {
      const expected = { assignees: [], progress: 0 };
      expect(await fromList(org.hr, unassignedId)).toMatchObject(expected);
      const detail = await api
        .by(org.hr, 'get', `/tasks/${unassignedId}`)
        .expect(200);
      expect(data(detail)).toMatchObject(expected);
    });

    it('returns the stored assignment date', async () => {
      const stored = await ctx.dataSource
        .getRepository(AssignedTaskEntity)
        .findOneByOrFail({
          task_id: sharedId,
          user_id: org.employee.user_id,
        });
      const listed = await fromList(org.employee, sharedId);
      expect(listed?.assignees[0].assigned_at).toBe(
        stored.assigned_at.toISOString(),
      );
    });

    it('keeps the scoping of the list', async () => {
      expect(await fromList(org.hr, outsiderTaskId)).toMatchObject({
        assignees: [person(org.outsider, 100)],
        progress: 100,
      });
      expect(await fromList(org.otherManager, outsiderTaskId)).toBeDefined();
      for (const user of [org.manager, org.employee]) {
        expect(await fromList(user, outsiderTaskId)).toBeUndefined();
        await api.by(user, 'get', `/tasks/${outsiderTaskId}`).expect(403);
      }
      for (const user of [org.otherManager, org.outsider]) {
        expect(await fromList(user, sharedId)).toBeUndefined();
      }
    });

    it('counts tasks, not assignees, in the pagination', async () => {
      const { total } = await listFor(org.hr);
      const page = data<{ data: TaskView[]; total: number; limit: number }>(
        await api.by(org.hr, 'get', '/tasks?page=1&limit=3').expect(200),
      );
      expect(page).toMatchObject({ total, limit: 3 });
      expect(page.data.map((task) => task.task_id)).toEqual([
        unassignedId,
        outsiderTaskId,
        sharedId,
      ]);
    });
  });

  it('deletes a task with its assignments', async () => {
    await api.by(org.manager, 'delete', `/tasks/${taskId}`).expect(200);
    await api.by(org.manager, 'get', `/tasks/${taskId}`).expect(404);
    const list = await api.by(org.employee2, 'get', '/tasks').expect(200);
    expect(
      data<{ data: { task_id: number }[] }>(list).data.map((t) => t.task_id),
    ).not.toContain(taskId);
  });
});
