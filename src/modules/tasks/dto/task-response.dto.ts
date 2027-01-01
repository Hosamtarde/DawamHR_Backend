import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TaskPriority, TaskStatus } from '../../../common/enums/enums';
import { UserResponseDto } from '../../users/dto/user-response.dto';

export class TaskResponseDto {
  @ApiProperty({ type: 'integer' })
  task_id!: number;

  @ApiProperty({ type: 'integer', description: 'User id of the creator' })
  assigned_by!: number;

  @ApiProperty()
  task_title!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ description: 'Date as `YYYY-MM-DD`' })
  deadline!: string;

  @ApiProperty({ enum: TaskPriority })
  task_priority!: TaskPriority;

  @ApiProperty({ enum: TaskStatus })
  task_status!: TaskStatus;

  @ApiProperty({ type: String, format: 'date-time' })
  created_at!: Date;
}

export class TaskAssigneeResponseDto {
  @ApiProperty({ type: 'integer' })
  user_id!: number;

  @ApiProperty()
  first_name!: string;

  @ApiProperty()
  last_name!: string;

  @ApiProperty({ type: String, nullable: true })
  profile_image!: string | null;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    maximum: 100,
    description: 'Progress of this person on the task',
  })
  completion_percentage!: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'When this person was assigned to the task',
  })
  assigned_at!: Date;
}

/** A task as returned by the two read endpoints. */
export class TaskWithAssigneesResponseDto extends TaskResponseDto {
  @ApiProperty({
    type: [TaskAssigneeResponseDto],
    description:
      'Everyone the task is assigned to, ordered by user id. Empty when nobody is assigned',
  })
  assignees!: TaskAssigneeResponseDto[];

  @ApiProperty({
    type: 'number',
    minimum: 0,
    maximum: 100,
    example: 62.5,
    description:
      'Completion percent: the average progress of the assignees, rounded to one decimal like `avgCompletion` in the tasks report. 0 when nobody is assigned',
  })
  progress!: number;
}

export class TaskListItemResponseDto extends TaskWithAssigneesResponseDto {
  @ApiPropertyOptional({
    type: UserResponseDto,
    description: 'Only for managers and HR, not in the list of an employee',
  })
  assigner?: UserResponseDto;
}

export class TaskDetailResponseDto extends TaskWithAssigneesResponseDto {
  @ApiProperty({ type: UserResponseDto })
  assigner!: UserResponseDto;
}

export class TaskWithAssignerResponseDto extends TaskResponseDto {
  @ApiProperty({ type: UserResponseDto })
  assigner!: UserResponseDto;
}

export class AssignedTaskResponseDto {
  @ApiProperty({ type: 'integer' })
  user_id!: number;

  @ApiProperty({ type: 'integer' })
  task_id!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  assigned_at!: Date;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: 100 })
  completion_percentage!: number;
}
